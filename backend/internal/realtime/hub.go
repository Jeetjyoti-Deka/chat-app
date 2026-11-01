package realtime

import (
	"sync"

	"github.com/google/uuid"
)

type Hub struct {
	mu      sync.RWMutex
	Clients map[uuid.UUID]map[*Client]struct{}
}

func New() *Hub {
	return &Hub{
		Clients: map[uuid.UUID]map[*Client]struct{}{},
	}
}

func (h *Hub) AddClient(client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if _, ok := h.Clients[client.UserID]; !ok {
		h.Clients[client.UserID] = map[*Client]struct{}{}
	}

	h.Clients[client.UserID][client] = struct{}{}
}

func (h *Hub) RemoveClient(client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()

	delete(h.Clients[client.UserID], client)

	if len(h.Clients[client.UserID]) == 0 {
		delete(h.Clients, client.UserID)
	}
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
