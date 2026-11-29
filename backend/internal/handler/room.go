package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func (hnd *Handler) CreateRoom(w http.ResponseWriter, r *http.Request) {
	otherUserID, err := uuid.Parse(r.PathValue("other_user_id"))
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	if userID == otherUserID {
		http.Error(w, "cannot create self room", http.StatusBadRequest)
		return
	}

	_, err = hnd.repo.GetUser(r.Context(), userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "user not found", http.StatusNotFound)
			return
		}

		hnd.logger.Error("error finding user", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}
	_, err = hnd.repo.GetUser(r.Context(), otherUserID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "user not found", http.StatusNotFound)
			return
		}

		hnd.logger.Error("error finding user", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	tx, err := hnd.pool.Begin(r.Context())
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback(r.Context())

	qtx := hnd.repo.WithTx(tx)

	roomID, err := qtx.CreateRoom(r.Context(), store.CreateRoomParams{Column1: userID, Column2: otherUserID})
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	err = qtx.CreateRoomMember(r.Context(), store.CreateRoomMemberParams{RoomID: roomID, UserID: userID})
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	err = qtx.CreateRoomMember(r.Context(), store.CreateRoomMemberParams{RoomID: roomID, UserID: otherUserID})
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	err = tx.Commit(r.Context())
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	if err := json.NewEncoder(w).Encode(map[string]any{
		"roomId": roomID,
	}); err != nil {
		return
	}
}

func (hnd *Handler) MarkRoomRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	roomID, err := uuid.Parse(r.PathValue("room_id"))
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	seq, err := strconv.ParseInt(r.URL.Query().Get("seq"), 10, 64)
	if err != nil || seq < 0 {
		http.Error(w, "invalid seq", http.StatusBadRequest)
		return
	}

	rows, err := hnd.repo.MarkRoomRead(r.Context(), store.MarkRoomReadParams{RoomID: roomID, UserID: userID, Seq: seq})

	if err != nil {
		hnd.logger.Error("mark room read error", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	if rows == 0 {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
