-- name: GetSessionByUserID :many
SELECT * FROM sessions
WHERE sessions.user_id = $1;

-- name: GetSessionByTokenHash :one
SELECT * FROM sessions
WHERE sessions.token_hash = $1;

-- name: CreateSession :exec
INSERT INTO sessions (
    token_hash,
    user_id,
    expires_at
)
VALUES ($1, $2, $3);

-- name: DeleteSessions :exec
DELETE FROM sessions
WHERE sessions.user_id = $1;

-- name: DeleteSession :exec
DELETE FROM sessions
WHERE sessions.user_id = $1 AND sessions.token_hash = $2;
