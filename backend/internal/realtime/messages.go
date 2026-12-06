package realtime

import (
	"context"
	"encoding/json"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/google/uuid"
)

type MessageType string

const (
	SendMessageType   MessageType = "send"
	AckMessageType    MessageType = "ack"
	ErrorMessageType  MessageType = "error"
	MsgMessageType    MessageType = "message"
	TypingMessageType MessageType = "typing"
)

type MessageService interface {
	SaveMessage(ctx context.Context, p messaging.SaveMessageParams) (messaging.SaveResult, error)
	RoomMemberIDs(ctx context.Context, roomID uuid.UUID) ([]uuid.UUID, error)
}

// Error codes sent in ErrorMessage.Code.
const (
	ErrCodeInvalidPayload = "invalid_payload"
	ErrCodeNotMember      = "not_member"
	ErrCodeInternal       = "internal"
)

type InboundEnvelope struct {
	Type    MessageType     `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

type OutboundEnvelope struct {
	Type    MessageType `json:"type"`
	Payload any         `json:"payload"`
}

type SendMessagePayload struct {
	RoomID      string `json:"roomId"`
	ClientMsgID string `json:"clientMsgId"`
	Text        string `json:"text"`
}

type TypingMessagePayload struct {
	RoomID string `json:"roomId"`
}

type TypingMessage struct {
	RoomID   string `json:"roomId"`
	SenderID string `json:"senderId"`
}

type ChatMessage struct {
	RoomID      string    `json:"roomId"`
	Seq         int64     `json:"seq"`
	SenderID    string    `json:"senderId"`
	ClientMsgID string    `json:"clientMsgId"`
	Text        string    `json:"text"`
	CreatedAt   time.Time `json:"createdAt"`
}

type AckMessage struct {
	ClientMsgID string    `json:"clientMsgId"`
	RoomID      string    `json:"roomId"`
	Seq         int64     `json:"seq"`
	CreatedAt   time.Time `json:"createdAt"`
}

type ErrorMessage struct {
	Code        string `json:"code"`
	Message     string `json:"message"`
	ClientMsgID string `json:"clientMsgId,omitempty"`
}

// func (h *Hub) onMessageReceived() {
// }
