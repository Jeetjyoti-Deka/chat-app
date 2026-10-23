-- name: GetUser :one
SELECT id, email
FROM users
WHERE id = $1;

-- name: GetUserFromEmail :one
SELECT * FROM users
WHERE email = $1;

-- name: CreateUser :one
INSERT INTO users (
	email,
	password_hash,
	username,
	last_seen_at
) VALUES ($1, $2, $3, $4)
RETURNING id;
