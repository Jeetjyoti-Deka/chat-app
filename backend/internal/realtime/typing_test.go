package realtime

import (
	"context"
	"encoding/json"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/coder/websocket"
	"github.com/google/uuid"
)

// How these tests prove that a frame was NOT delivered, without waiting on a
// timer: after the typing frames, the same connection sends a chat `send`.
// One read pump handles its frames in order, and every outbound frame goes
// through the recipient's single FIFO `send` channel. So the reply to that
// `send` (ack, message or error) is a barrier: whatever a client reads before
// it is everything the earlier typing frames produced.

// fakeMessages is an in-memory MessageService with a single room.
type fakeMessages struct {
	roomID      uuid.UUID
	members     []uuid.UUID
	memberCalls atomic.Int64 // RoomMemberIDs calls, i.e. DB queries in production
	seq         atomic.Int64
}

func (f *fakeMessages) RoomMemberIDs(_ context.Context, roomID uuid.UUID) ([]uuid.UUID, error) {
	f.memberCalls.Add(1)
	if roomID != f.roomID {
		return nil, nil // unknown room: no members, like the real query
	}
	return f.members, nil
}

func (f *fakeMessages) SaveMessage(_ context.Context, p messaging.SaveMessageParams) (messaging.SaveResult, error) {
	if p.RoomID != f.roomID || !slices.Contains(f.members, p.SenderID) {
		return messaging.SaveResult{}, messaging.ErrNotMember
	}
	return messaging.SaveResult{Seq: f.seq.Add(1), CreatedAt: time.Now()}, nil
}

// newTypingHub returns a hub backed by one room with the given members. The
// interval is set before any connection exists, so nothing races on it.
func newTypingHub(t *testing.T, interval time.Duration, members ...uuid.UUID) (*Hub, *fakeMessages, string) {
	t.Helper()
	fake := &fakeMessages{roomID: uuid.New(), members: members}
	hub := newTestHub(t)
	hub.MsgService = fake
	hub.typingMinInterval = interval
	url, _ := newTestServer(t, hub)
	return hub, fake, url
}

type testFrame struct {
	Type    MessageType     `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

func readTestFrame(t *testing.T, conn *websocket.Conn) testFrame {
	t.Helper()
	var f testFrame
	if err := json.Unmarshal(readFrame(t, conn), &f); err != nil {
		t.Fatalf("decode frame: %v", err)
	}
	return f
}

// expectFrame reads the next frame, checks its type and decodes its payload.
func expectFrame[T any](t *testing.T, conn *websocket.Conn, want MessageType) T {
	t.Helper()
	f := readTestFrame(t, conn)
	if f.Type != want {
		t.Fatalf("frame type = %q (payload %s), want %q", f.Type, f.Payload, want)
	}
	var p T
	if err := json.Unmarshal(f.Payload, &p); err != nil {
		t.Fatalf("decode %s payload: %v", want, err)
	}
	return p
}

func writeTestFrame(t *testing.T, conn *websocket.Conn, typ MessageType, payload any) {
	t.Helper()
	b, err := json.Marshal(map[string]any{"type": typ, "payload": payload})
	if err != nil {
		t.Fatalf("encode frame: %v", err)
	}
	if err := conn.Write(t.Context(), websocket.MessageText, b); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func sendTyping(t *testing.T, conn *websocket.Conn, roomID uuid.UUID) {
	t.Helper()
	writeTestFrame(t, conn, TypingMessageType, TypingMessagePayload{RoomID: roomID.String()})
}

// sendChat sends a chat message and returns its clientMsgId. Used as the
// barrier described at the top of the file.
func sendChat(t *testing.T, conn *websocket.Conn, roomID uuid.UUID) string {
	t.Helper()
	id := uuid.NewString()
	writeTestFrame(t, conn, SendMessageType, SendMessagePayload{
		RoomID: roomID.String(), ClientMsgID: id, Text: "hi",
	})
	return id
}

func waitForClients(t *testing.T, hub *Hub, counts map[uuid.UUID]int) {
	t.Helper()
	waitFor(t, "clients registered", func() bool {
		for id, n := range counts {
			if len(hub.GetClients(id)) != n {
				return false
			}
		}
		return true
	})
}

// Typing reaches every connection of the other members, carries the sender
// from the session, and is not echoed to any of the typer's own tabs.
func TestTypingReachesOtherMembersOnly(t *testing.T) {
	alice, bob := uuid.New(), uuid.New()
	hub, fake, url := newTypingHub(t, time.Hour, alice, bob)

	alice1 := dial(t, url, alice)
	defer alice1.CloseNow()
	alice2 := dial(t, url, alice)
	defer alice2.CloseNow()
	bob1 := dial(t, url, bob)
	defer bob1.CloseNow()
	waitForClients(t, hub, map[uuid.UUID]int{alice: 2, bob: 1})

	sendTyping(t, alice1, fake.roomID)
	msgID := sendChat(t, alice1, fake.roomID) // barrier

	got := expectFrame[TypingMessage](t, bob1, TypingMessageType)
	if got.RoomID != fake.roomID.String() || got.SenderID != alice.String() {
		t.Fatalf("typing payload = %+v, want room %s sender %s", got, fake.roomID, alice)
	}
	expectFrame[ChatMessage](t, bob1, MsgMessageType)

	// The typer's other tab and the typing tab itself see only the chat
	// message's frames: no typing in front of them.
	if m := expectFrame[ChatMessage](t, alice2, MsgMessageType); m.ClientMsgID != msgID {
		t.Fatalf("alice's other tab got message %s, want %s", m.ClientMsgID, msgID)
	}
	if a := expectFrame[AckMessage](t, alice1, AckMessageType); a.ClientMsgID != msgID {
		t.Fatalf("alice's typing tab got ack %s, want %s", a.ClientMsgID, msgID)
	}
}

// A user outside the room gets not_member, and the members receive nothing.
func TestTypingFromNonMemberIsRejected(t *testing.T) {
	alice, bob, mallory := uuid.New(), uuid.New(), uuid.New()
	hub, fake, url := newTypingHub(t, time.Hour, alice, bob)

	alice1 := dial(t, url, alice)
	defer alice1.CloseNow()
	bob1 := dial(t, url, bob)
	defer bob1.CloseNow()
	mallory1 := dial(t, url, mallory)
	defer mallory1.CloseNow()
	waitForClients(t, hub, map[uuid.UUID]int{alice: 1, bob: 1, mallory: 1})

	sendTyping(t, mallory1, fake.roomID)
	msgID := sendChat(t, mallory1, fake.roomID) // barrier: also rejected

	if e := expectFrame[ErrorMessage](t, mallory1, ErrorMessageType); e.Code != ErrCodeNotMember || e.ClientMsgID != "" {
		t.Fatalf("typing reply = %+v, want not_member without clientMsgId", e)
	}
	if e := expectFrame[ErrorMessage](t, mallory1, ErrorMessageType); e.ClientMsgID != msgID {
		t.Fatalf("send reply = %+v, want error for %s", e, msgID)
	}

	// Mallory's read pump is done with the typing frame, so anything it
	// fanned out to bob is already in bob's buffer. Bob's next frame must be
	// alice's message, not mallory's typing.
	sendChat(t, alice1, fake.roomID)
	if m := expectFrame[ChatMessage](t, bob1, MsgMessageType); m.SenderID != alice.String() {
		t.Fatalf("bob got message from %s, want %s", m.SenderID, alice)
	}
}

// Regression test: the throttle limits attempts, not successes. A burst of
// rejected frames (here: a room the user isn't in) must cost one DB query and
// one error frame, not one per frame.
func TestTypingThrottleCountsRejectedFrames(t *testing.T) {
	alice, mallory := uuid.New(), uuid.New()
	hub, fake, url := newTypingHub(t, time.Hour, alice)

	mallory1 := dial(t, url, mallory)
	defer mallory1.CloseNow()
	waitForClients(t, hub, map[uuid.UUID]int{mallory: 1})

	const burst = 50
	for range burst {
		sendTyping(t, mallory1, fake.roomID)
	}
	msgID := sendChat(t, mallory1, fake.roomID) // barrier

	if e := expectFrame[ErrorMessage](t, mallory1, ErrorMessageType); e.Code != ErrCodeNotMember || e.ClientMsgID != "" {
		t.Fatalf("first reply = %+v, want typing not_member", e)
	}
	if e := expectFrame[ErrorMessage](t, mallory1, ErrorMessageType); e.ClientMsgID != msgID {
		t.Fatalf("second reply = %+v, want the send's error: more than one typing frame got through", e)
	}
	// The rejected send fails in SaveMessage, before any member lookup.
	if n := fake.memberCalls.Load(); n != 1 {
		t.Fatalf("member lookups for %d typing frames = %d, want 1", burst, n)
	}
}

// A member typing steadily is forwarded at most once per interval.
func TestTypingThrottleDropsBurstFromMember(t *testing.T) {
	alice, bob := uuid.New(), uuid.New()
	hub, fake, url := newTypingHub(t, time.Hour, alice, bob)

	alice1 := dial(t, url, alice)
	defer alice1.CloseNow()
	bob1 := dial(t, url, bob)
	defer bob1.CloseNow()
	waitForClients(t, hub, map[uuid.UUID]int{alice: 1, bob: 1})

	for range 10 {
		sendTyping(t, alice1, fake.roomID)
	}
	sendChat(t, alice1, fake.roomID) // barrier

	expectFrame[TypingMessage](t, bob1, TypingMessageType)
	expectFrame[ChatMessage](t, bob1, MsgMessageType) // not a second typing
}

// Once the interval has passed, typing is forwarded again.
func TestTypingAllowedAgainAfterInterval(t *testing.T) {
	const interval = 100 * time.Millisecond
	alice, bob := uuid.New(), uuid.New()
	hub, fake, url := newTypingHub(t, interval, alice, bob)

	alice1 := dial(t, url, alice)
	defer alice1.CloseNow()
	bob1 := dial(t, url, bob)
	defer bob1.CloseNow()
	waitForClients(t, hub, map[uuid.UUID]int{alice: 1, bob: 1})

	sendTyping(t, alice1, fake.roomID)
	expectFrame[TypingMessage](t, bob1, TypingMessageType)

	// The server stamped the first frame before bob could read it, so more
	// than `interval` has passed by the time the second one arrives.
	time.Sleep(interval + 50*time.Millisecond)

	sendTyping(t, alice1, fake.roomID)
	sendChat(t, alice1, fake.roomID) // barrier
	expectFrame[TypingMessage](t, bob1, TypingMessageType)
	expectFrame[ChatMessage](t, bob1, MsgMessageType)
}
