package realtime

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/google/uuid"
)

func newTestServer(t *testing.T, hub *Hub) (url string, served <-chan uuid.UUID) {
	ch := make(chan uuid.UUID, 16)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		userID := uuid.MustParse(r.URL.Query().Get("user"))
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		hub.Serve(r.Context(), NewClient(userID, conn, hub))
		ch <- userID
	}))
	t.Cleanup(srv.Close)
	return "ws" + strings.TrimPrefix(srv.URL, "http"), ch
}

func newTestHub(t *testing.T) *Hub {
	t.Helper()
	return New(nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func dial(t *testing.T, url string, userID uuid.UUID) *websocket.Conn {
	t.Helper()
	conn, _, err := websocket.Dial(t.Context(), url+"?user="+userID.String(), nil)
	if err != nil {
		t.Fatalf("websocket dial: %v", err)
	}
	return conn
}

func readFrame(t *testing.T, conn *websocket.Conn) []byte {
	t.Helper()
	readCtx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	_, frame, err := conn.Read(readCtx)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	return frame
}

func TestEnqueuedFrameIsDelivered(t *testing.T) {
	hub := newTestHub(t)
	url, _ := newTestServer(t, hub)
	userID := uuid.New()
	conn := dial(t, url, userID)
	defer conn.CloseNow()

	// wait until the server side has registered the connection
	waitFor(t, "client registered", func() bool {
		return len(hub.GetClients(userID)) == 1
	})

	want := []byte(`{"type":"message"}`)
	if ok := hub.GetClients(userID)[0].Enqueue(want); !ok {
		t.Fatalf("Enqueue returned false on an empty buffer")
	}

	got := readFrame(t, conn)
	if string(got) != string(want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestDeliverToMultipleTabs(t *testing.T) {
	hub := newTestHub(t)
	url, _ := newTestServer(t, hub)
	userID := uuid.New()
	conn1 := dial(t, url, userID)
	defer conn1.CloseNow()
	conn2 := dial(t, url, userID)
	defer conn2.CloseNow()
	// wait until the server side has registered the connection
	waitFor(t, "clients registered", func() bool {
		return len(hub.GetClients(userID)) == 2
	})

	want := []byte(`{"type":"message"}`)
	for _, c := range hub.GetClients(userID) {
		if ok := c.Enqueue(want); !ok {
			t.Fatalf("Enqueue returned false on an empty buffer")
		}
	}

	got := readFrame(t, conn1)
	if string(got) != string(want) {
		t.Fatalf("got %q, want %q", got, want)
	}

	got = readFrame(t, conn2)
	if string(got) != string(want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestCleanup(t *testing.T) {
	hub := newTestHub(t)
	url, ch := newTestServer(t, hub)
	userID := uuid.New()
	conn := dial(t, url, userID)
	defer conn.CloseNow()

	waitFor(t, "client registered", func() bool {
		return len(hub.GetClients(userID)) == 1
	})

	conn.Close(websocket.StatusNormalClosure, "")

	select {
	case <-ch:
	case <-time.After(2 * time.Second):
		t.Fatal("Serve did not return after the client closed")
	}

	if len(hub.GetClients(userID)) != 0 {
		t.Fatal("client not removed")
	}
}

// newNoWriterServer registers each connection and runs only the read pump.
// Nothing drains send, so the buffer fills at exactly outboundChSize frames.
func newNoWriterServer(t *testing.T, hub *Hub) (url string, clients <-chan *Client) {
	ch := make(chan *Client, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		userID := uuid.MustParse(r.URL.Query().Get("user"))
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		c := NewClient(userID, conn, hub)
		hub.addClient(c)
		ch <- c // hand the server-side client to the test
		c.ReadPump(r.Context())
		hub.removeClient(c)
		c.Close()
	}))
	t.Cleanup(srv.Close)
	return "ws" + strings.TrimPrefix(srv.URL, "http"), ch
}

func TestKick(t *testing.T) {
	hub := newTestHub(t)
	url, ch := newNoWriterServer(t, hub)
	userID := uuid.New()
	conn := dial(t, url, userID)
	defer conn.CloseNow()

	var c *Client

	select {
	case c = <-ch:
	case <-time.After(2 * time.Second):
		t.Fatal("did not get client")
	}

	for i := range outboundChSize {
		ok := c.Enqueue([]byte(strconv.Itoa(i + 1)))
		if !ok {
			t.Fatalf("could not fill the buffer completely, filled till %v", i+1)
		}
	}

	if ok := c.Enqueue([]byte(strconv.Itoa(outboundChSize + 1))); ok {
		t.Fatal("filled one more than the buffer size")
	}

	readCtx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()

	_, _, err := conn.Read(readCtx)
	if err == nil {
		t.Fatal("did not trigger slow consumer kick")
	}

	if websocket.CloseStatus(err) != slowConsumerCode {
		t.Fatalf("wrong code. want %v, got %v", slowConsumerCode, websocket.CloseStatus(err))
	}

	waitFor(t, "client dropped", func() bool {
		return len(hub.GetClients(userID)) == 0
	})
}
