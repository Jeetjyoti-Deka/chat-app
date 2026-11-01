package handler

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/config"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/realtime"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	repo   *store.Queries
	logger *slog.Logger
	pool   *pgxpool.Pool
	cfg    *config.Config
	hub    *realtime.Hub
}

func New(repo *store.Queries, logger *slog.Logger, pool *pgxpool.Pool, cfg *config.Config, hub *realtime.Hub) *Handler {
	return &Handler{repo: repo, logger: logger, pool: pool, cfg: cfg, hub: hub}
}

type contextKey string

const userIDKey contextKey = "userID"
const sessionKey contextKey = "session"

func hashToken(val string) []byte {
	tokenHash := sha256.Sum256([]byte(val))
	return tokenHash[:]
}

func (h *Handler) AuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sessionCookie, err := r.Cookie("session_id")
		if err != nil {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		token := hashToken(sessionCookie.Value)

		session, err := h.repo.GetSessionByTokenHash(r.Context(), token)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			h.logger.Error("error getting session", "err", err)
			w.WriteHeader(http.StatusInternalServerError)
			return
		}

		if !session.ExpiresAt.After(time.Now()) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		ctx := context.WithValue(r.Context(), userIDKey, session.UserID)
		ctx = context.WithValue(ctx, sessionKey, session.TokenHash)
		r = r.WithContext(ctx)

		next.ServeHTTP(w, r)

	})
}

type GetRoomsResponse struct {
	ID               uuid.UUID  `json:"id"`
	LastSeq          int64      `json:"last_seq"`
	CreatedAt        time.Time  `json:"created_at"`
	MeLastRead       int64      `json:"me_last_read"`
	OtherLastRead    int64      `json:"other_last_read"`
	LastMessageSeq   *int64     `json:"last_message_seq"`
	SenderID         *uuid.UUID `json:"sender_id"`
	Body             *string    `json:"body"`
	LastMsgCreatedAt *time.Time `json:"last_msg_created_at"`
	ClientMsgID      *uuid.UUID `json:"client_msg_id"`
	UnreadCount      int64      `json:"unread_count"`
	OtherUserID      uuid.UUID  `json:"other_user_id"`
	Username         string     `json:"username"`
}

func uuidFromPguuid(val pgtype.UUID) *uuid.UUID {
	var ID *uuid.UUID
	if val.Valid {
		id, err := uuid.FromBytes(val.Bytes[:])
		if err == nil {
			ID = &id
		}
	}
	return ID
}

func (h *Handler) GetRooms(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	rows, err := h.repo.GetRooms(r.Context(), userID)
	if err != nil {
		h.logger.Error("error getting rooms", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	rooms := []GetRoomsResponse{}

	for _, row := range rows {
		rooms = append(rooms, GetRoomsResponse{
			ID:               row.ID,
			LastSeq:          row.LastSeq,
			CreatedAt:        row.CreatedAt,
			MeLastRead:       row.MeLastRead,
			OtherLastRead:    row.OtherLastRead,
			LastMessageSeq:   &row.LastSeq,
			SenderID:         uuidFromPguuid(row.SenderID),
			Body:             &row.Body.String,
			LastMsgCreatedAt: &row.LastMsgCreatedAt.Time,
			ClientMsgID:      uuidFromPguuid(row.ClientMsgID),
			UnreadCount:      int64(row.UnreadCount),
			OtherUserID:      row.OtherUserID,
			Username:         row.Username,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string]any{
		"rooms": rooms,
	}); err != nil {
		return
	}
}
