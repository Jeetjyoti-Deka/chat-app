-- name: GetUser :one
SELECT id, email, username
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

-- name: SearchUsers :many
SELECT id, username FROM users
WHERE LOWER(username) LIKE LOWER(@prefix::text) || '%' AND id != @user_id
ORDER BY LOWER(username) = LOWER(@query::text) DESC, LOWER(username)
LIMIT 20;
