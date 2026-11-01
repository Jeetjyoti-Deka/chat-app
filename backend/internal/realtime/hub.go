package realtime

import (
	"sync"

	"github.com/coder/websocket"
	"github.com/google/uuid"
)

type Hub struct {
	mu      sync.RWMutex
	Clients map[uuid.UUID]*websocket.Conn
}

func New() *Hub {
	return &Hub{
		Clients: map[uuid.UUID]*websocket.Conn{},
	}
}

func (h *Hub) AddClient(userID uuid.UUID, c *websocket.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.Clients[userID] = c
}

func (h *Hub) RemoveClient(userID uuid.UUID) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.Clients[userID].CloseNow()

	h.Clients[userID] = nil
}

func (h *Hub) GetClient(userID uuid.UUID) *websocket.Conn {
	h.mu.Lock()
	defer h.mu.Unlock()

	return h.Clients[userID]
}
