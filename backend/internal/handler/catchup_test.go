package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/config"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/realtime"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/testdb"
	"github.com/coder/websocket"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestReconnectCatchUp proves the client never loses a message across a
// disconnect (phase-1-design §4), end to end: real signup/login cookies, real
// WebSocket connections, real Postgres, real history endpoint.
//
//  1. Alice is connected and sees seq 1..3 live.
//  2. Alice disconnects; Bob sends seq 4..6 while she is gone.
//  3. Alice reconnects (socket FIRST), then Bob sends seq 7 before her fetch.
//  4. Alice fetches after=3 and gets exactly 4..7. Seq 7 arrives on both
//     paths; the union (deduped by seq) is 4..7 with no gaps.
func TestReconnectCatchUp(t *testing.T) {
	env := newTestEnv(t)

	alice := env.newUser(t, "alice")
	bob := env.newUser(t, "bob")
	roomID := env.createRoom(t, bob, alice.id)

	aliceConn := env.dial(t, alice)
	bobConn := env.dial(t, bob)
	env.waitForConns(t, alice.id, 1)
	env.waitForConns(t, bob.id, 1)

	// 1. Alice is online and sees seq 1..3 live.
	for i := 1; i <= 3; i++ {
		seq := sendAndAwaitAck(t, bobConn, roomID, fmt.Sprintf("live %d", i))
		if seq != int64(i) {
			t.Fatalf("live send %d: got seq %d", i, seq)
		}
		if got := readChatMessage(t, aliceConn); got.Seq != int64(i) {
			t.Fatalf("alice live: got seq %d, want %d", got.Seq, i)
		}
	}
	lastSeq := int64(3)

	// 2. Alice drops. Waiting until the hub has no connection for her makes
	// "the messages below went to nobody" true, not just likely.
	if err := aliceConn.Close(websocket.StatusNormalClosure, ""); err != nil {
		t.Fatalf("alice close: %v", err)
	}
	env.waitForConns(t, alice.id, 0)

	sent := map[int64]string{} // seq -> text, for everything Alice missed
	for i := 1; i <= 3; i++ {
		text := fmt.Sprintf("while away %d", i)
		sent[sendAndAwaitAck(t, bobConn, roomID, text)] = text
	}

	// 3. Reconnect FIRST, then fetch. Bob sends between the two steps: this is
	// the window where fetch-then-connect would lose a message.
	aliceConn = env.dial(t, alice)
	env.waitForConns(t, alice.id, 1)

	overlapText := "sent between reconnect and fetch"
	overlapSeq := sendAndAwaitAck(t, bobConn, roomID, overlapText)
	sent[overlapSeq] = overlapText

	live := readChatMessage(t, aliceConn)
	if live.Seq != overlapSeq {
		t.Fatalf("alice live after reconnect: got seq %d, want %d", live.Seq, overlapSeq)
	}

	// 4. Catch up.
	history, hasMore := env.fetchAfter(t, alice, roomID, lastSeq)
	if hasMore {
		t.Fatalf("after=%d: hasMore=true, want false", lastSeq)
	}

	wantSeqs := []int64{4, 5, 6, 7}
	if len(history) != len(wantSeqs) {
		t.Fatalf("after=%d: got %d messages %v, want seqs %v",
			lastSeq, len(history), seqsOf(history), wantSeqs)
	}
	for i, m := range history {
		if m.Seq != wantSeqs[i] {
			t.Fatalf("after=%d: got seqs %v, want %v", lastSeq, seqsOf(history), wantSeqs)
		}
		if m.Text != sent[m.Seq] {
			t.Errorf("seq %d: text %q, want %q", m.Seq, m.Text, sent[m.Seq])
		}
		if m.SenderID != bob.id.String() {
			t.Errorf("seq %d: senderId %s, want bob %s", m.Seq, m.SenderID, bob.id)
		}
		if m.RoomID != roomID.String() {
			t.Errorf("seq %d: roomId %s, want %s", m.Seq, m.RoomID, roomID)
		}
	}

	// The client's merge rule: drop anything with seq <= lastSeq, dedupe the
	// rest by seq. The overlap message came on both paths; that's a harmless
	// duplicate. The union must be contiguous from lastSeq+1.
	merged := map[int64]bool{}
	for _, m := range append(history, live) {
		if m.Seq > lastSeq {
			merged[m.Seq] = true
		}
	}
	for seq := lastSeq + 1; seq <= overlapSeq; seq++ {
		if !merged[seq] {
			t.Fatalf("gap after merge: seq %d missing (merged %v)", seq, merged)
		}
	}
	if len(merged) != int(overlapSeq-lastSeq) {
		t.Fatalf("merged %d distinct seqs, want %d", len(merged), overlapSeq-lastSeq)
	}

	// A brand-new client (seen nothing) catches up with after=0.
	all, _ := env.fetchAfter(t, alice, roomID, 0)
	if got := seqsOf(all); len(got) != 7 || got[0] != 1 || got[6] != 7 {
		t.Fatalf("after=0: got seqs %v, want 1..7", got)
	}
}

// --- test environment --------------------------------------------------------

type testEnv struct {
	pool *pgxpool.Pool
	hub  *realtime.Hub
	srv  *httptest.Server
}

type testUser struct {
	id     uuid.UUID
	client *http.Client // carries the session cookie
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	pool := testdb.New(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	repo := store.New(pool)
	hub := realtime.New(messaging.NewService(pool, repo), logger)
	hnd := New(repo, logger, pool, &config.Config{SessionTTL: time.Hour}, hub)

	// Same routes as cmd/server/main.go (only the ones this test uses).
	mux := http.NewServeMux()
	mux.HandleFunc("POST /signup", hnd.Signup)
	mux.HandleFunc("POST /login", hnd.Login)
	mux.Handle("POST /room/{other_user_id}", hnd.AuthMiddleware(http.HandlerFunc(hnd.CreateRoom)))
	mux.Handle("GET /rooms/{room_id}/messages", hnd.AuthMiddleware(http.HandlerFunc(hnd.GetMessages)))
	mux.Handle("GET /ws", hnd.AuthMiddleware(http.HandlerFunc(hnd.UpgradeWS)))

	// TLS because the session cookie is always Secure, and a cookie jar
	// won't send a Secure cookie over plain HTTP.
	srv := httptest.NewTLSServer(mux)
	t.Cleanup(srv.Close)

	return &testEnv{pool: pool, hub: hub, srv: srv}
}

// newUser signs up and logs in through the real endpoints, so the returned
// client holds a real session cookie.
func (e *testEnv) newUser(t *testing.T, name string) testUser {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	// Copy: srv.Client() returns one shared client, and each user needs its own jar.
	client := *e.srv.Client()
	client.Jar = jar

	email := name + "@example.test"
	password := "correct horse battery staple"
	e.postJSON(t, &client, "/signup", map[string]string{
		"email": email, "username": name, "password": password,
	}, http.StatusNoContent)
	e.postJSON(t, &client, "/login", map[string]string{
		"email": email, "password": password,
	}, http.StatusNoContent)

	var id uuid.UUID
	if err := e.pool.QueryRow(t.Context(),
		"SELECT id FROM users WHERE email = $1", email).Scan(&id); err != nil {
		t.Fatalf("look up %s: %v", name, err)
	}
	return testUser{id: id, client: &client}
}

func (e *testEnv) createRoom(t *testing.T, from testUser, other uuid.UUID) uuid.UUID {
	t.Helper()
	resp := e.postJSON(t, from.client, "/room/"+other.String(), nil, http.StatusCreated)
	var body struct {
		RoomID uuid.UUID `json:"roomId"`
	}
	if err := json.Unmarshal(resp, &body); err != nil {
		t.Fatalf("decode create room: %v", err)
	}
	return body.RoomID
}

func (e *testEnv) postJSON(t *testing.T, c *http.Client, path string, body any, want int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	resp, err := c.Post(e.srv.URL+path, "application/json", &buf)
	if err != nil {
		t.Fatalf("POST %s: %v", path, err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != want {
		t.Fatalf("POST %s: status %d, want %d: %s", path, resp.StatusCode, want, data)
	}
	return data
}

func (e *testEnv) fetchAfter(t *testing.T, u testUser, roomID uuid.UUID, after int64) ([]realtime.ChatMessage, bool) {
	t.Helper()
	url := fmt.Sprintf("%s/rooms/%s/messages?after=%d", e.srv.URL, roomID, after)
	resp, err := u.client.Get(url)
	if err != nil {
		t.Fatalf("GET messages: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		data, _ := io.ReadAll(resp.Body)
		t.Fatalf("GET messages after=%d: status %d: %s", after, resp.StatusCode, data)
	}
	var body GetMessagesResponse
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("decode messages: %v", err)
	}
	return body.Messages, body.HasMore
}

func (e *testEnv) dial(t *testing.T, u testUser) *websocket.Conn {
	t.Helper()
	url := "wss" + strings.TrimPrefix(e.srv.URL, "https") + "/ws"
	conn, _, err := websocket.Dial(t.Context(), url, &websocket.DialOptions{HTTPClient: u.client})
	if err != nil {
		t.Fatalf("websocket dial: %v", err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	return conn
}

// waitForConns polls the hub until userID has exactly n connections. Dial
// returns once the handshake is done, slightly before Hub.Serve registers the
// client, so a send right after Dial could otherwise miss the new connection.
func (e *testEnv) waitForConns(t *testing.T, userID uuid.UUID, n int) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for len(e.hub.GetClients(userID)) != n {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %d connections for %s (have %d)",
				n, userID, len(e.hub.GetClients(userID)))
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// --- WebSocket frames ----------------------------------------------------------

type inboundFrame struct {
	Type    realtime.MessageType `json:"type"`
	Payload json.RawMessage      `json:"payload"`
}

func readFrame(t *testing.T, conn *websocket.Conn) inboundFrame {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatalf("read frame: %v", err)
	}
	var f inboundFrame
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatalf("decode frame %s: %v", data, err)
	}
	return f
}

func readChatMessage(t *testing.T, conn *websocket.Conn) realtime.ChatMessage {
	t.Helper()
	f := readFrame(t, conn)
	if f.Type != realtime.MsgMessageType {
		t.Fatalf("got frame type %q (%s), want %q", f.Type, f.Payload, realtime.MsgMessageType)
	}
	var m realtime.ChatMessage
	if err := json.Unmarshal(f.Payload, &m); err != nil {
		t.Fatalf("decode message: %v", err)
	}
	return m
}

// sendAndAwaitAck sends one message and blocks until the server acks it.
// The ack is sent after the transaction commits, so when this returns the
// message is durable and has its seq.
func sendAndAwaitAck(t *testing.T, conn *websocket.Conn, roomID uuid.UUID, text string) int64 {
	t.Helper()
	clientMsgID := uuid.NewString()
	frame, err := json.Marshal(map[string]any{
		"type": realtime.SendMessageType,
		"payload": realtime.SendMessagePayload{
			RoomID:      roomID.String(),
			ClientMsgID: clientMsgID,
			Text:        text,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	if err := conn.Write(ctx, websocket.MessageText, frame); err != nil {
		t.Fatalf("write send: %v", err)
	}

	f := readFrame(t, conn)
	if f.Type != realtime.AckMessageType {
		t.Fatalf("got frame type %q (%s), want ack", f.Type, f.Payload)
	}
	var ack realtime.AckMessage
	if err := json.Unmarshal(f.Payload, &ack); err != nil {
		t.Fatalf("decode ack: %v", err)
	}
	if ack.ClientMsgID != clientMsgID {
		t.Fatalf("ack for %s, want %s", ack.ClientMsgID, clientMsgID)
	}
	return ack.Seq
}

func seqsOf(ms []realtime.ChatMessage) []int64 {
	out := make([]int64, len(ms))
	for i, m := range ms {
		out[i] = m.Seq
	}
	return out
}
