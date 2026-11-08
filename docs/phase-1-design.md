# Phase 1: Version 1 on a single server

Status: **in progress**. Builds the contract from `phase-0-design.md` on one server.

**Ownership:** Jeet writes all handlers, queries, the send transaction and the WebSocket hub. Claude wrote the scaffolding (§1) and reviews everything else.

**Done when:** two browsers can sign up, open a direct room, chat live, reload and see history, and a killed-and-restarted socket catches up with no lost or duplicated messages, with a test that proves the last part.

---

## 1. Stack (decided, scaffolded)

| Concern | Choice | Why | Alternative not taken |
|---|---|---|---|
| Router | `net/http` `ServeMux` | Go 1.22+ patterns (`GET /rooms/{id}/messages`, `r.PathValue("id")`) cover everything we need, with no dependency | chi: nicer middleware grouping, but not needed |
| Postgres driver | `pgx/v5` + `pgxpool` | Native Postgres protocol, the fastest Go driver, first-class transactions | `database/sql` + `lib/pq`: `lib/pq` is in maintenance mode |
| Queries | `sqlc` | You write real SQL; it generates type-safe Go. No ORM hiding the queries interviewers ask about | Hand-written `pgx` scans (more boilerplate); GORM (hides SQL) |
| Migrations | `golang-migrate` (CLI) | Plain `up`/`down` SQL files; already installed | goose |
| Logging | `log/slog` (JSON) | Standard library, structured output that CloudWatch can query | zap/zerolog |
| Config | Environment variables (`internal/config`) | 12-factor; ECS task definitions inject env | Config files |
| WebSocket | **Decide in §3** | | |

**Layout**

```
backend/
  cmd/server/main.go      wiring, graceful HTTP shutdown        (Claude)
  internal/config/        env loading                           (Claude)
  migrations/             schema from phase-0 §4                (Claude)
  queries/*.sql           sqlc input                            (Jeet)
  internal/store/         sqlc output, generated, don't edit
  internal/auth/          password hashing, sessions, middleware (Jeet)
  internal/httpapi/       HTTP handlers                         (Jeet)
  internal/chat/          hub, connections, send transaction    (Jeet)
```

The `sqlc.yaml` override maps `uuid` to `github.com/google/uuid`. Run `go get github.com/google/uuid` after the first `make sqlc`.

---

## 2. HTTP layer (Jeet)

Questions to answer here before writing the handlers:

- **Session middleware:** how does the user ID get from the cookie to the handler? (Hint: `context.WithValue` with an unexported key type. Why unexported?)
- **Password hashing:** what argon2id parameters, and how are salt and parameters stored inside `password_hash` so they can change later?
- **Timing on login:** does a wrong email return faster than a wrong password? Why does that matter, and how do you even it out?
- **The `GET /rooms` query:** one query or N+1? Write the SQL.
- **History paging:** the exact SQL for `before` and `after`, and why `before` needs `ORDER BY seq DESC LIMIT n` followed by a reversal.

## 3. WebSocket hub (Jeet)

Questions to answer here before writing the hub:

- **Library:** `github.com/coder/websocket` (context-aware, actively maintained) or `github.com/gorilla/websocket` (most widely used; a connection allows only one concurrent reader and one concurrent writer). Pick one and say why.
- **Goroutines per connection:** a read pump and a write pump. Who owns closing the connection? What happens when the outbound buffer is full?
- **Routing:** route by room (`roomID → set of conns`) or by user (`userID → set of conns`, then look up room members)? How does an already-open connection learn about a newly created room?
- **Concurrency model:** one hub goroutine owning the maps and talking over channels, or a mutex around the maps? Name the trade-offs.
- **Send path:** where does the send transaction run? Not in the hub goroutine, because a slow database would block every room. So where?
- **Presence:** where is the per-user connection count kept, and when exactly do you broadcast "offline"?

## 4. Proof

- [x] Integration test against real Postgres: concurrent sends to one room produce `seq` 1..N with no gaps or duplicates.
- [x] Test: resending the same `clientMsgId` returns the same `seq`, and `last_seq` does not move.
- [ ] Test: disconnect, send messages from another client, reconnect with `after=lastSeq`, and get exactly the missed ones.
- [ ] README section.
