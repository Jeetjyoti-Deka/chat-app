package messaging_test

import (
	"fmt"
	"slices"
	"sync"
	"testing"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/testdb"
	"github.com/google/uuid"
)

const n = 20

func TestConcurrentSends(t *testing.T) {
	pool := testdb.New(t)
	user1 := testdb.CreateUser(t, pool, "alice")
	user2 := testdb.CreateUser(t, pool, "john")
	room := testdb.CreateDirectRoom(t, pool, user1, user2)

	s := messaging.NewService(pool, store.New(pool))

	type result struct {
		res messaging.SaveResult
		err error
	}

	start := make(chan struct{})
	var wg sync.WaitGroup
	respCh := make(chan result, n)

	for i := range n {
		wg.Go(func() {
			<-start
			res, err := s.SaveMessage(t.Context(), messaging.SaveMessageParams{
				RoomID:      room,
				SenderID:    user1,
				ClientMsgID: uuid.New(),
				Text:        fmt.Sprintf("test message %d", i+1),
			})
			respCh <- result{res: res, err: err}
		})
	}

	close(start)
	wg.Wait()
	close(respCh)

	// 1. What SaveMessage returned: no errors, no duplicates, seqs exactly 1..n.
	seqs := make([]int64, 0, n)
	for resp := range respCh {
		if resp.err != nil {
			t.Fatalf("save message: %v", resp.err)
		}
		if resp.res.IsDuplicate {
			t.Fatalf("unexpected duplicate for seq %d", resp.res.Seq)
		}
		seqs = append(seqs, resp.res.Seq)
	}

	slices.Sort(seqs)
	want := make([]int64, n)
	for i := range want {
		want[i] = int64(i + 1)
	}
	if !slices.Equal(seqs, want) {
		t.Fatalf("returned seqs = %v, want 1..%d", seqs, n)
	}

	// 2. What is in the database. The primary key makes seqs distinct, so
	// count = n, min = 1 and max = n together mean exactly {1..n}: no gaps.
	var count, minSeq, maxSeq int64
	err := pool.QueryRow(t.Context(),
		`SELECT COUNT(*), COALESCE(MIN(seq), 0), COALESCE(MAX(seq), 0)
		   FROM messages WHERE room_id = $1`, room,
	).Scan(&count, &minSeq, &maxSeq)
	if err != nil {
		t.Fatalf("query messages: %v", err)
	}
	if count != n || minSeq != 1 || maxSeq != n {
		t.Fatalf("messages: count=%d min=%d max=%d, want count=%d min=1 max=%d",
			count, minSeq, maxSeq, n, n)
	}

	// 3. The counter matches the messages.
	var lastSeq int64
	if err := pool.QueryRow(t.Context(),
		`SELECT last_seq FROM rooms WHERE id = $1`, room,
	).Scan(&lastSeq); err != nil {
		t.Fatalf("query room: %v", err)
	}
	if lastSeq != n {
		t.Fatalf("rooms.last_seq = %d, want %d", lastSeq, n)
	}

	// 4. The sender has read everything they sent; the other member has read nothing.
	readSeq := func(user uuid.UUID) int64 {
		t.Helper()
		var v int64
		if err := pool.QueryRow(t.Context(),
			`SELECT last_read_seq FROM room_members WHERE room_id = $1 AND user_id = $2`,
			room, user,
		).Scan(&v); err != nil {
			t.Fatalf("query last_read_seq: %v", err)
		}
		return v
	}
	if got := readSeq(user1); got != n {
		t.Fatalf("sender last_read_seq = %d, want %d", got, n)
	}
	if got := readSeq(user2); got != 0 {
		t.Fatalf("other member last_read_seq = %d, want 0", got)
	}
}

func TestDuplicatedSend(t *testing.T) {
	pool := testdb.New(t)
	user1 := testdb.CreateUser(t, pool, "alice")
	user2 := testdb.CreateUser(t, pool, "john")
	room := testdb.CreateDirectRoom(t, pool, user1, user2)

	s := messaging.NewService(pool, store.New(pool))
	clientMessageID := uuid.New()

	res, err := s.SaveMessage(t.Context(), messaging.SaveMessageParams{
		RoomID:      room,
		SenderID:    user1,
		ClientMsgID: clientMessageID,
		Text:        "duplicate message",
	})
	if err != nil {
		t.Fatalf("first save message: %v", err)
	}

	if res.IsDuplicate {
		t.Fatalf("first message: want IsDuplicate=false, got true")
	}
	if res.Seq != 1 {
		t.Fatalf("first message: seq = %d, want 1", res.Seq)
	}

	firstMsgSeq, firstMsgCreatedAt := res.Seq, res.CreatedAt

	// Same clientMsgId, different text: a retry is identified by clientMsgId alone,
	// so the original message wins and the new text is ignored.
	res, err = s.SaveMessage(t.Context(), messaging.SaveMessageParams{
		RoomID:      room,
		SenderID:    user1,
		ClientMsgID: clientMessageID,
		Text:        "edited message",
	})
	if err != nil {
		t.Fatalf("duplicate save message: %v", err)
	}

	if !res.IsDuplicate {
		t.Fatalf("want IsDuplicate=true, got false")
	}
	if res.Seq != firstMsgSeq || !res.CreatedAt.Equal(firstMsgCreatedAt) {
		t.Fatalf("duplicate: got seq=%d createdAt=%v, want seq=%d createdAt=%v",
			res.Seq, res.CreatedAt, firstMsgSeq, firstMsgCreatedAt)
	}

	// Exactly one row, and it holds the original text.
	var count int64
	var body string
	if err := pool.QueryRow(t.Context(),
		`SELECT COUNT(*), MIN(body) FROM messages WHERE room_id = $1`, room,
	).Scan(&count, &body); err != nil {
		t.Fatalf("query messages: %v", err)
	}
	if count != 1 {
		t.Fatalf("messages in room = %d, want 1", count)
	}
	if body != "duplicate message" {
		t.Fatalf("stored body = %q, want the original %q", body, "duplicate message")
	}

	// The duplicate's increment was rolled back.
	var lastSeq int64
	if err := pool.QueryRow(t.Context(),
		`SELECT last_seq FROM rooms WHERE id = $1`, room,
	).Scan(&lastSeq); err != nil {
		t.Fatalf("query room: %v", err)
	}
	if lastSeq != 1 {
		t.Fatalf("rooms.last_seq = %d, want 1 (duplicate must not move it)", lastSeq)
	}

	// The next new message gets seq 2: no gap was left behind by the duplicate.
	res, err = s.SaveMessage(t.Context(), messaging.SaveMessageParams{
		RoomID:      room,
		SenderID:    user1,
		ClientMsgID: uuid.New(),
		Text:        "next message",
	})
	if err != nil {
		t.Fatalf("next save message: %v", err)
	}
	if res.IsDuplicate || res.Seq != 2 {
		t.Fatalf("next message: got seq=%d duplicate=%v, want seq=2 duplicate=false",
			res.Seq, res.IsDuplicate)
	}
}
