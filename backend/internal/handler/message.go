package handler

import (
	"encoding/json"
	"math"
	"net/http"
	"slices"
	"strconv"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/realtime"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
)

const (
	defaultMessageLimit = 50
	maxMessageLimit     = 100
)

// GetMessagesResponse is the body of GET /rooms/{room_id}/messages.
// Messages are always oldest first. HasMore reports whether more messages
// exist beyond this page in the direction that was asked for.
type GetMessagesResponse struct {
	Messages []realtime.ChatMessage `json:"messages"`
	HasMore  bool                   `json:"hasMore"`
}

// GetMessages pages through a room's history by seq.
//
//	?before=N  the newest `limit` messages with seq < N (scrolling up)
//	?after=N   the oldest `limit` messages with seq > N (catch-up; N may be 0)
//	neither    the newest `limit` messages (opening a room)
func (hnd *Handler) GetMessages(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	roomID, err := uuid.Parse(r.PathValue("room_id"))
	if err != nil {
		http.Error(w, "Invalid room_id", http.StatusBadRequest)
		return
	}

	query := r.URL.Query()
	beforeStr := query.Get("before")
	afterStr := query.Get("after")

	if beforeStr != "" && afterStr != "" {
		http.Error(w, "Provide at most one of before or after", http.StatusBadRequest)
		return
	}

	// No cursor means "latest page": everything is before MaxInt64.
	isAfter := afterStr != ""
	var cursor int64 = math.MaxInt64
	switch {
	case beforeStr != "":
		cursor, err = strconv.ParseInt(beforeStr, 10, 64)
		if err != nil || cursor <= 0 {
			http.Error(w, "Invalid before cursor", http.StatusBadRequest)
			return
		}
	case isAfter:
		// after=0 is valid: a client that has seen nothing yet.
		cursor, err = strconv.ParseInt(afterStr, 10, 64)
		if err != nil || cursor < 0 {
			http.Error(w, "Invalid after cursor", http.StatusBadRequest)
			return
		}
	}

	limit := int64(defaultMessageLimit)
	if limitStr := query.Get("limit"); limitStr != "" {
		limit, err = strconv.ParseInt(limitStr, 10, 32)
		if err != nil || limit <= 0 || limit > maxMessageLimit {
			http.Error(w, "Invalid limit", http.StatusBadRequest)
			return
		}
	}

	isMember, err := hnd.repo.IsMember(r.Context(), store.IsMemberParams{
		RoomID: roomID,
		UserID: userID,
	})
	if err != nil {
		hnd.logger.Error("error checking room membership", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}
	if !isMember {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}

	// Fetch one extra row to learn whether another page exists.
	fetch := int32(limit + 1)
	var messages []store.Message
	if isAfter {
		messages, err = hnd.repo.GetMessagesAfter(r.Context(), store.GetMessagesAfterParams{
			RoomID:       roomID,
			After:        cursor,
			MessageLimit: fetch,
		})
	} else {
		messages, err = hnd.repo.GetMessagesBefore(r.Context(), store.GetMessagesBeforeParams{
			RoomID:       roomID,
			Before:       cursor,
			MessageLimit: fetch,
		})
	}
	if err != nil {
		hnd.logger.Error("error fetching messages", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	// In both directions the extra row is the one farthest from the cursor,
	// i.e. the last element, so trim before reversing.
	hasMore := len(messages) > int(limit)
	if hasMore {
		messages = messages[:limit]
	}
	if !isAfter {
		// GetMessagesBefore returns newest first; the client wants oldest first.
		slices.Reverse(messages)
	}

	resp := GetMessagesResponse{
		Messages: make([]realtime.ChatMessage, 0, len(messages)),
		HasMore:  hasMore,
	}
	for _, m := range messages {
		resp.Messages = append(resp.Messages, realtime.ChatMessage{
			RoomID:      m.RoomID.String(),
			Seq:         m.Seq,
			SenderID:    m.SenderID.String(),
			ClientMsgID: m.ClientMsgID.String(),
			Text:        m.Body,
			CreatedAt:   m.CreatedAt,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		hnd.logger.Error("error encoding messages", "err", err)
	}
}
