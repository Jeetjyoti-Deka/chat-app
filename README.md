# chat-app

A real-time chat backend in Go, with a Next.js frontend. Built to go deep on
the hard parts of chat: per-room message ordering, delivery guarantees across
reconnects, slow clients, multi-instance fan-out, and measured load numbers.

> **Status:** Phase 1 (single server) in progress. Auth, rooms, sending over
> WebSocket, and history paging work; read receipts and the reconnect
> catch-up test are next. See [Roadmap](#roadmap).

## How it works

**Per-room, gap-free sequence numbers.** Every message gets a `seq` that is
1, 2, 3… within its room, assigned under the room's row lock inside the insert
transaction. Because there are no gaps, a client that has seen up to `seq = N`
knows exactly what it is missing and asks for `after=N`. This one decision
drives ordering, catch-up after reconnect, and history paging.
→ [`docs/phase-0-design.md`](docs/phase-0-design.md) §1

**Idempotent sends.** The client attaches a `clientMsgId` (UUID) to each send.
A retry with the same ID returns the original `seq` instead of inserting a
duplicate.

**Slow clients are disconnected, not waited on.** Each connection has a
64-frame outbound buffer. If it fills up, the server closes the connection
with code `4001` instead of blocking the sender or dropping frames. That is
safe only because of gap-free `seq`: the client reconnects and catches up.
→ [`docs/phase-1-design.md`](docs/phase-1-design.md) §3.1

**Dead connections are found by heartbeat.** A peer that vanishes without
closing (Wi-Fi drop, sleeping laptop, a NAT forgetting the connection) never
makes `Read` fail. The server pings every connection every 20 s; no pong
within 10 s closes it, so cleanup runs as usual. The pings also keep quiet
connections under the load balancer's 60 s idle limit.
→ [`docs/phase-1-design.md`](docs/phase-1-design.md) §3.2

**The server is the source of truth.** The sender comes from the session
cookie and the timestamp from the database, never from the client.

## Proof so far

Integration tests run against a real Postgres (`chat_test`), with `-race`:

- 20 concurrent sends to one room produce `seq` 1..20, with no gaps or duplicates.
- Re-sending the same `clientMsgId` returns the original `seq`, and `last_seq` does not move.
- WebSocket outbound path: delivery, multiple tabs per user, slow-client kick,
  and cleanup with no leaked goroutines.
- Reconnect catch-up, end to end (real signup, cookies, WebSocket and history
  endpoint): a client that disconnects, misses messages, reconnects first and
  then fetches `?after=lastSeq` gets exactly the missed messages, with no gap.
- Heartbeat: the server pings every connection every 20 s. A client that stops
  answering (a peer gone without a FIN) is detected within interval + pong
  timeout and removed from the hub; a responsive client is never dropped.

## API (Phase 1)

| Method | Path | Notes |
|---|---|---|
| `POST` | `/signup`, `/login` | sets a `session_id` cookie |
| `DELETE` | `/logout` | |
| `GET` | `/rooms` | rooms with last message and unread count |
| `POST` | `/room/{other_user_id}` | create a one-to-one room |
| `GET` | `/rooms/{room_id}/messages` | `?before=N` / `?after=N` / neither (latest); `limit` ≤ 100; returns `{messages, hasMore}` |
| `GET` | `/ws` | WebSocket; client sends `send`, server sends `ack`, `message`, `error` |

## Running locally

Requires Go 1.26, Docker, [`golang-migrate`](https://github.com/golang-migrate/migrate),
and [`sqlc`](https://sqlc.dev) (only if you change queries).

```bash
cd backend
cp .env.example .env
make db-up         # Postgres 17 in Docker
make migrate-up
make run           # :8080

make test-db       # create and migrate chat_test
make test          # go test -race ./...
```

Frontend:

```bash
cd frontend
pnpm install
pnpm dev           # :3000
```

## Layout

```
backend/
  cmd/server/          entry point, routes
  internal/handler/    HTTP handlers, auth middleware
  internal/messaging/  send transaction (seq assignment, idempotency)
  internal/realtime/   WebSocket hub, read/write pumps
  internal/store/      sqlc-generated queries
  migrations/          golang-migrate SQL
  queries/             sqlc source SQL
docs/                  one design doc per phase
frontend/              Next.js app
```

## Roadmap

- [ ] **Phase 1: single server.** Auth, rooms, WebSocket hub, history *(in progress)*
- [ ] **Phase 2: delivery guarantees.** Reconnect catch-up, duplicate handling end to end
- [ ] **Phase 3: multiple servers.** Fan-out via Redis pub/sub; presence and typing in Redis
- [ ] **Phase 4: load testing.** ~10k connections, p50/p99 latency, memory per connection
- [ ] **Phase 5: AWS.** Terraform, ECS behind an ALB, RDS, ElastiCache, CI/CD, monthly cost
- [ ] **Phase 6: hardening.** Per-user rate limiting, backpressure, graceful shutdown
