package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/auth"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

type LoginPayload struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (p LoginPayload) Validate() error {
	if strings.TrimSpace(p.Email) == "" {
		return errors.New("email is required")
	}

	if _, err := mail.ParseAddress(p.Email); err != nil {
		return errors.New("invalid email")
	}

	if p.Password == "" {
		return errors.New("password is required")
	}

	return nil
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var payload LoginPayload

	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		h.logger.Error("login payload decode error", "err", err)
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}

	if err := payload.Validate(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	user, err := h.repo.GetUserFromEmail(r.Context(), payload.Email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			auth.ComparePassword(payload.Password, auth.DummyPasswordHash())
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		h.logger.Error("error finding user", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	match, err := auth.ComparePassword(payload.Password, user.PasswordHash)
	if err != nil {
		h.logger.Error("password compare error", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	if !match {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	tokenStr, tokenHash, err := auth.GenerateSessionToken()
	if err != nil {
		h.logger.Error("error generating token", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}
	expiry := time.Now().Add(h.cfg.SessionTTL)

	if err := h.repo.CreateSession(r.Context(), store.CreateSessionParams{
		TokenHash: tokenHash,
		UserID:    user.ID,
		ExpiresAt: expiry,
	}); err != nil {
		h.logger.Error("error creating session", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	auth.SetSessionCookie(w, tokenStr, expiry, h.cfg.CookieSecure)
	w.WriteHeader(http.StatusNoContent)
}

type SignupPayload struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Username string `json:"username"`
}

func (h *Handler) Signup(w http.ResponseWriter, r *http.Request) {
	var payload SignupPayload

	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		h.logger.Error("signup payload decode error", "err", err)
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}

	hashPassword, err := auth.HashPassword(payload.Password)
	if err != nil {
		h.logger.Error("signup password hash error", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	_, err = h.repo.CreateUser(r.Context(), store.CreateUserParams{
		Email:        payload.Email,
		PasswordHash: hashPassword,
		Username:     payload.Username,
		LastSeenAt: pgtype.Timestamptz{
			Time:  time.Now(),
			Valid: true,
		},
	})
	if err != nil {
		var pgErr *pgconn.PgError

		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			switch pgErr.ConstraintName {
			case "users_email_key":
				http.Error(w, "Email already exists", http.StatusConflict)
			case "users_username_key":
				http.Error(w, "Username already exists", http.StatusConflict)
			default:
				http.Error(w, "Conflict", http.StatusConflict)
			}
			return
		}
		h.logger.Error("error creating user", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	sessionTokenHash, ok := r.Context().Value(sessionKey).([]byte)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	if err := h.repo.DeleteSession(r.Context(), store.DeleteSessionParams{UserID: userID, TokenHash: sessionTokenHash}); err != nil {
		h.logger.Error("error deleting user", "err", err)
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
