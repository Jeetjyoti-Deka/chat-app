package handler

import (
	"net/http"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/realtime"
	"github.com/coder/websocket"
	"github.com/google/uuid"
)

func (h *Handler) UpgradeWS(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	opts := websocket.AcceptOptions{
		OriginPatterns: []string{"http://localhost:3000"},
	}
	c, err := websocket.Accept(w, r, &opts)
	if err != nil {
		h.logger.Error("connection upgrade failed", "err", err)
		return
	}

	client := realtime.NewClient(userID, c)

	h.hub.AddClient(client)
	defer h.hub.RemoveClient(client)
	
	// read and write pump
	client.ReadPump(r.Context())
}
