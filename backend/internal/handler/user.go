package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Field order must match store.GetUserRow (ID, Email, Username): converting
// between struct types requires identical fields in identical order.
type GetMeResponse struct {
	ID       uuid.UUID `json:"id"`
	Email    string    `json:"email"`
	Username string    `json:"username"`
}

func (hnd *Handler) GetMe(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	user, err := hnd.repo.GetUser(r.Context(), userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "not authorized", http.StatusUnauthorized)
			return
		}
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(GetMeResponse(user)); err != nil {
		return
	}
}

// likeEscaper makes user input match literally inside a LIKE pattern. In LIKE,
// `%` means "any characters" and `_` means "any one character", so q="_"
// would match every username. Backslash is Postgres's default LIKE escape
// character, so it is escaped first.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

type SearchResponseUser struct {
	ID       uuid.UUID `json:"id"`
	Username string    `json:"username"`
}

func (hnd *Handler) SearchUsers(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(userIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		http.Error(w, "invalid query", http.StatusBadRequest)
		return

	}
	users, err := hnd.repo.SearchUsers(r.Context(), store.SearchUsersParams{
		Prefix: likeEscaper.Replace(q), // for LIKE: wildcards escaped
		Query:  q,                      // for the exact-match sort: raw
		UserID: userID,
	})
	if err != nil {
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	searchResponse := []SearchResponseUser{}
	for _, u := range users {
		searchResponse = append(searchResponse, SearchResponseUser(u))
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string][]SearchResponseUser{
		"users": searchResponse,
	}); err != nil {
		return
	}
}
