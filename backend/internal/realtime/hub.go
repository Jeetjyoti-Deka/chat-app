package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/google/uuid"
)

const (
	// maxTextBytes caps a message body. It also bounds the worst-case memory
	// of a full outbound buffer (phase-1-design §3.1).
	maxTextBytes = 4096
	// sendTimeout bounds the save transaction plus the member lookup.
	sendTimeout = 5 * time.Second
)

type Hub struct {
	mu                sync.RWMutex
	Clients           map[uuid.UUID]map[*Client]struct{}
	MsgService        MessageService
	logger            *slog.Logger
	pingInterval      time.Duration
	pongTimeout       time.Duration
	typingMinInterval time.Duration
}

func New(msgService MessageService, logger *slog.Logger) *Hub {
	return &Hub{
		Clients:           map[uuid.UUID]map[*Client]struct{}{},
		MsgService:        msgService,
		logger:            logger,
		pingInterval:      defaultPingInterval,
		pongTimeout:       defaultPongTimeout,
		typingMinInterval: defaultTypingMinInterval,
	}
}

func (h *Hub) addClient(client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if _, ok := h.Clients[client.UserID]; !ok {
		h.Clients[client.UserID] = map[*Client]struct{}{}
	}

	h.Clients[client.UserID][client] = struct{}{}
}

func (h *Hub) removeClient(client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()

	delete(h.Clients[client.UserID], client)

	if len(h.Clients[client.UserID]) == 0 {
		delete(h.Clients, client.UserID)
	}
}

func (h *Hub) Serve(ctx context.Context, client *Client) {
	h.addClient(client)
	ctx, cancel := context.WithCancel(ctx)
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		client.WritePump(ctx)
	}()

	go func() {
		defer wg.Done()
		client.PingTicker(ctx)
	}()

	client.ReadPump(ctx)
	h.removeClient(client)
	cancel()
	wg.Wait()
	client.Close()
}

func (h *Hub) GetClients(userID uuid.UUID) []*Client {
	h.mu.RLock()
	defer h.mu.RUnlock()

	clientMp := h.Clients[userID]
	if len(clientMp) == 0 {
		return []*Client{}
	}

	clients := []*Client{}

	for client := range clientMp {
		clients = append(clients, client)
	}
	return clients
}

// handleSend runs on the sender's read pump goroutine: validate, save, ack
// the sender, then fan the message out to every member connection.
func (h *Hub) handleSend(ctx context.Context, from *Client, p SendMessagePayload) {
	roomID, err := uuid.Parse(p.RoomID)
	if err != nil {
		h.sendError(from, ErrCodeInvalidPayload, "roomId must be a UUID", p.ClientMsgID)
		return
	}
	clientMsgID, err := uuid.Parse(p.ClientMsgID)
	if err != nil {
		h.sendError(from, ErrCodeInvalidPayload, "clientMsgId must be a UUID", "")
		return
	}
	if strings.TrimSpace(p.Text) == "" {
		h.sendError(from, ErrCodeInvalidPayload, "text must not be empty", p.ClientMsgID)
		return
	}
	if len(p.Text) > maxTextBytes {
		h.sendError(from, ErrCodeInvalidPayload, "text is too long", p.ClientMsgID)
		return
	}

	// Detached from the connection's cancellation on purpose: once the save
	// commits, the broadcast must still happen even if the sender's socket
	// closes in the meantime. The timeout still bounds the work.
	opCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), sendTimeout)
	defer cancel()

	res, err := h.MsgService.SaveMessage(opCtx, messaging.SaveMessageParams{
		RoomID:      roomID,
		SenderID:    from.UserID, // from the session, never from the payload
		ClientMsgID: clientMsgID,
		Text:        p.Text,
	})
	if err != nil {
		if errors.Is(err, messaging.ErrNotMember) {
			h.sendError(from, ErrCodeNotMember, "not a member of this room", p.ClientMsgID)
			return
		}
		h.logger.Error("save message", "room_id", roomID, "user_id", from.UserID, "err", err)
		h.sendError(from, ErrCodeInternal, "could not save message", p.ClientMsgID)
		return
	}

	ack, err := encodeFrame(AckMessageType, AckMessage{
		ClientMsgID: p.ClientMsgID,
		RoomID:      p.RoomID,
		Seq:         res.Seq,
		CreatedAt:   res.CreatedAt,
	})
	if err != nil {
		h.logger.Error("encode ack", "err", err)
		return
	}
	from.Enqueue(ack)

	// A duplicate was already broadcast when it was first saved, so only the
	// ack is repeated. Recipients dedupe by seq anyway.
	if res.IsDuplicate {
		return
	}

	memberIDs, err := h.MsgService.RoomMemberIDs(opCtx, roomID)
	if err != nil {
		// The message is committed; recipients recover it through seq-gap
		// detection or the catch-up fetch on reconnect.
		h.logger.Error("room member ids", "room_id", roomID, "err", err)
		return
	}

	// Marshal once, enqueue the same bytes to every connection.
	frame, err := encodeFrame(MsgMessageType, ChatMessage{
		RoomID:      p.RoomID,
		Seq:         res.Seq,
		SenderID:    from.UserID.String(),
		ClientMsgID: p.ClientMsgID,
		Text:        p.Text,
		CreatedAt:   res.CreatedAt,
	})
	if err != nil {
		h.logger.Error("encode message", "err", err)
		return
	}

	for _, memberID := range memberIDs {
		for _, c := range h.GetClients(memberID) {
			if c == from {
				continue // the sending tab already got the ack
			}
			c.Enqueue(frame)
		}
	}
}

func (h *Hub) handleTyping(ctx context.Context, from *Client, payload TypingMessagePayload) {
	now := time.Now()
	if now.Sub(from.lastTypingTime) < h.typingMinInterval {
		return
	}
	from.lastTypingTime = now

	roomID, err := uuid.Parse(payload.RoomID)
	if err != nil {
		h.sendError(from, ErrCodeInvalidPayload, "roomId must be a UUID", "")
		return
	}

	opCtx, cancel := context.WithTimeout(ctx, 1*time.Second)
	defer cancel()
	memberIDs, err := h.MsgService.RoomMemberIDs(opCtx, roomID)
	if err != nil {
		h.logger.Error("room member ids", "room_id", roomID, "err", err)
		return
	}

	isMember := false
	for _, id := range memberIDs {
		if id == from.UserID {
			isMember = true
		}
	}
	if !isMember {
		h.sendError(from, ErrCodeNotMember, "not a member of this room", "")
		return
	}

	frame, err := encodeFrame(TypingMessageType, TypingMessage{
		RoomID:   payload.RoomID,
		SenderID: from.UserID.String(),
	})
	if err != nil {
		h.logger.Error("error encoding frame", "err", err)
		return
	}

	for _, id := range memberIDs {
		if id == from.UserID {
			continue // no need to show clients of the same user that he is typing
		}
		clients := h.GetClients(id)
		for _, c := range clients {
			c.Enqueue(frame)
		}
	}
}

func (h *Hub) sendError(to *Client, code, msg, clientMsgID string) {
	frame, err := encodeFrame(ErrorMessageType, ErrorMessage{
		Code:        code,
		Message:     msg,
		ClientMsgID: clientMsgID,
	})
	if err != nil {
		h.logger.Error("encode error frame", "err", err)
		return
	}
	to.Enqueue(frame)
}

func encodeFrame(t MessageType, payload any) ([]byte, error) {
	return json.Marshal(OutboundEnvelope{Type: t, Payload: payload})
}
