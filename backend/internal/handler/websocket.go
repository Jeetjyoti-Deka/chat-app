package handler

import (
	"net/http"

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
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	if cur := h.hub.GetClient(userID); cur != nil {
		if cur != c {
			h.hub.RemoveClient(userID)
			h.hub.AddClient(userID, c)
		}
	}
}
