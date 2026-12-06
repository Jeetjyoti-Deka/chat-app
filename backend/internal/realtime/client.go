package realtime

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/google/uuid"
)

const outboundChSize = 64
const writeTimeout = 5 * time.Second
const slowConsumerCode websocket.StatusCode = 4001

// Heartbeat defaults. Each Hub copies them into its own fields (see New),
// so tests can shorten them per hub without racing other connections.
const defaultPingInterval = 20 * time.Second
const defaultPongTimeout = 10 * time.Second
const defaultTypingMinInterval = 1 * time.Second

type Client struct {
	UserID         uuid.UUID
	Conn           *websocket.Conn
	send           chan []byte
	Hub            *Hub
	kickOnce       sync.Once
	lastTypingTime time.Time
}

func NewClient(userID uuid.UUID, conn *websocket.Conn, h *Hub) *Client {
	return &Client{UserID: userID, Conn: conn, send: make(chan []byte, outboundChSize), Hub: h}
}

func (c *Client) Close() {
	c.Conn.CloseNow()
}

func (c *Client) ReadPump(ctx context.Context) {
	for {
		_, msg, err := c.Conn.Read(ctx)
		if err != nil {
			break
		}

		// parse message
		var incEnvelope InboundEnvelope
		if err := json.Unmarshal(msg, &incEnvelope); err != nil {
			c.Hub.logger.Warn("decode inbound envelope", "user_id", c.UserID, "err", err)
			return
		}

		switch incEnvelope.Type {
		case SendMessageType:
			var sendPayload SendMessagePayload
			if err := json.Unmarshal(incEnvelope.Payload, &sendPayload); err != nil {
				c.Hub.logger.Warn("decode send payload", "user_id", c.UserID, "err", err)
				return
			}
			c.Hub.handleSend(ctx, c, sendPayload)
		case TypingMessageType:
			var typingMessagePayload TypingMessagePayload
			if err := json.Unmarshal(incEnvelope.Payload, &typingMessagePayload); err != nil {
				c.Hub.logger.Warn("decode typing payload", "user_id", c.UserID, "err", err)
				return
			}
			c.Hub.handleTyping(ctx, c, typingMessagePayload)

		default:
			c.Hub.logger.Debug("unknown message type", "user_id", c.UserID, "type", incEnvelope.Type)
		}
	}

}

// Enqueue queues a frame without blocking
func (c *Client) Enqueue(frame []byte) bool {
	select {
	case c.send <- frame:
		return true
	default:
		c.kick(slowConsumerCode, "slow consumer")
		return false
	}
}

func (c *Client) kick(code websocket.StatusCode, reason string) {
	c.kickOnce.Do(func() {
		go func() {
			_ = c.Conn.Close(code, reason)
		}()
	})
}

func (c *Client) WritePump(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case message := <-c.send:
			writeCtx, cancel := context.WithTimeout(
				ctx,
				writeTimeout,
			)

			err := c.Conn.Write(writeCtx, websocket.MessageText, message)
			cancel()

			if err != nil {
				return
			}
		}
	}
}

func (c *Client) PingTicker(ctx context.Context) {
	ticker := time.NewTicker(c.Hub.pingInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return

		case <-ticker.C:
			pingCtx, cancel := context.WithTimeout(ctx, c.Hub.pongTimeout)

			err := c.Conn.Ping(pingCtx)
			cancel()

			if err != nil {
				_ = c.Conn.CloseNow()
				return
			}
		}
	}
}
