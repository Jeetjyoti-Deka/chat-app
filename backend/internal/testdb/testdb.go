// Package testdb gives integration tests a clean, migrated Postgres database.
//
// Tests run against a separate database (TEST_DATABASE_URL, e.g. chat_test) so
// they never touch dev data. Create and migrate it once with `make test-db`.
//
// Each call to New:
//  1. takes a Postgres advisory lock, so tests in different packages (which
//     `go test ./...` runs as parallel processes) never truncate each other's data,
//  2. truncates every table,
//  3. returns a pool that is closed, and the lock released, when the test ends.
package testdb

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// lockKey is an arbitrary constant shared by every test process.
const lockKey = 0x63686174 // "chat"

// New returns a pool connected to an empty test database.
// The test is skipped when TEST_DATABASE_URL is not set.
func New(t testing.TB) *pgxpool.Pool {
	t.Helper()

	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; run `make test-db` and use `make test`")
	}
	mustBeTestDB(t, dsn)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// The advisory lock is held on its own connection for the whole test.
	// Session-level locks are released when that connection closes.
	lockConn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("testdb: connect: %v", err)
	}
	if _, err := lockConn.Exec(ctx, "SELECT pg_advisory_lock($1)", lockKey); err != nil {
		t.Fatalf("testdb: advisory lock: %v", err)
	}

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("testdb: pool: %v", err)
	}

	t.Cleanup(func() {
		pool.Close()
		lockConn.Close(context.Background()) // releases the advisory lock
	})

	// CASCADE follows the foreign keys; listing every table keeps it explicit.
	if _, err := pool.Exec(ctx,
		"TRUNCATE messages, room_members, rooms, sessions, users CASCADE"); err != nil {
		t.Fatalf("testdb: truncate (did you run `make test-db`?): %v", err)
	}

	return pool
}

// mustBeTestDB refuses to run against a database whose name doesn't end in
// "_test", because New truncates every table.
func mustBeTestDB(t testing.TB, dsn string) {
	t.Helper()
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("testdb: parse TEST_DATABASE_URL: %v", err)
	}
	if name := strings.TrimPrefix(u.Path, "/"); !strings.HasSuffix(name, "_test") {
		t.Fatalf("testdb: refusing to truncate database %q: name must end in _test", name)
	}
}

// CreateUser inserts a user with the given username and returns its ID.
// The password hash is a placeholder; these users never log in.
func CreateUser(t testing.TB, pool *pgxpool.Pool, username string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	err := pool.QueryRow(context.Background(),
		`INSERT INTO users (email, username, password_hash)
		 VALUES ($1, $2, 'test-placeholder')
		 RETURNING id`,
		username+"@example.test", username,
	).Scan(&id)
	if err != nil {
		t.Fatalf("testdb: create user %q: %v", username, err)
	}
	return id
}

// CreateDirectRoom creates a direct room between a and b, with both as members,
// and returns the room ID.
func CreateDirectRoom(t testing.TB, pool *pgxpool.Pool, a, b uuid.UUID) uuid.UUID {
	t.Helper()
	ctx := context.Background()

	var roomID uuid.UUID
	err := pool.QueryRow(ctx,
		`INSERT INTO rooms (direct_lo, direct_hi)
		 VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
		 RETURNING id`,
		a, b,
	).Scan(&roomID)
	if err != nil {
		t.Fatalf("testdb: create room: %v", err)
	}

	if _, err := pool.Exec(ctx,
		`INSERT INTO room_members (room_id, user_id) VALUES ($1, $2), ($1, $3)`,
		roomID, a, b); err != nil {
		t.Fatalf("testdb: add room members: %v", err)
	}
	return roomID
}
