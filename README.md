# chat-app

Real-time one-to-one chat with a Go backend and a Next.js frontend, deployed on
AWS. The focus is on what makes chat hard: keeping messages in order, recovering
what a client missed while it was offline, handling retries without duplicates,
and coping with clients that are slow or silently gone.

<!-- TODO before v1.0: drag chat-app-demo-animated.mp4 in here using GitHub's web editor. -->
https://github.com/user-attachments/assets/1e9b7441-fdbe-43be-89cd-c351c504c7f9

> **Live demo on request.** To keep costs down, the server runs only when it is
> needed, so [chat.jeetdev.com](https://chat.jeetdev.com) is usually offline.

**Stack:** Go (`net/http`, pgx, sqlc), PostgreSQL 17, WebSockets, Next.js, Docker
Compose, Caddy, Terraform, GitHub Actions, AWS (EC2, ECR, Systems Manager).

## How it works

### Messages are numbered per room, with no gaps

Every message gets a `seq` of 1, 2, 3… within its room. The number is assigned
while holding a lock on the room's row, in the same transaction that inserts the
message:

- Two messages in one room can never commit out of order.
- A rolled-back send also rolls back its number, so there are never gaps.

A client that has everything up to `seq = N` therefore knows exactly what it is
missing, and asks for `?after=N`. The same number drives message order, history
paging and unread counts (`last_seq - last_read_seq`, with no `COUNT(*)`).

The trade-off is that sends to the *same* room happen one at a time. That is fine
for one-to-one chat, but would need another look for very large rooms.
[Design doc](docs/phase-0-design.md)

### A dropped connection loses nothing

Messages are saved first and broadcast only after the commit, so the database
always has the full history. When the socket drops, the client reconnects with
increasing, randomised delays, then fetches everything after the last `seq` it
has. It drops duplicates and fills gaps by `seq`, so it never depends on messages
arriving in the right order.

### Retrying a send is safe

The client attaches its own ID (`clientMsgId`) to each message and resends it if
no `ack` arrived. A unique constraint catches the repeat, and the server answers
with the original `seq` instead of storing the message twice.

### Slow clients are disconnected, not waited for

Each connection has a buffer of 64 outgoing messages. If it fills up, the server
closes that connection instead of blocking the sender or silently dropping
messages. This is safe because the client reconnects and catches up.
[Design doc](docs/phase-1-design.md)

### Dead connections are found by heartbeat

A laptop that goes to sleep doesn't close its connection, so the server would
never notice. It pings every client every 20 seconds and removes any that don't
answer within 10.

### The server doesn't trust the client

The sender comes from the session cookie and the timestamp from the database.
Passwords are hashed with Argon2id, only a hash of each session token is stored,
and the WebSocket handshake checks the `Origin` header.

## Deployment

Everything runs on one small ARM instance (`t4g.small`), described in Terraform.

```mermaid
flowchart TB
    B[Browser] -->|HTTPS, WSS| C
    subgraph EC2[EC2 instance, Docker Compose]
        C[Caddy<br/>TLS, reverse proxy]
        C -->|chat.jeetdev.com| W[Next.js]
        C -->|api.chat.jeetdev.com| S[Go server]
        S --> P[(PostgreSQL)]
    end
    G[GitHub Actions] -->|push images| R[ECR]
    G -->|run deploy script| M[Systems Manager]
    M --> EC2
    R -->|pull images| EC2
```

**Every push to `main`:**

1. Lint and test both apps, including running every migration up, down and up again.
2. Build four ARM images, tagged with the commit SHA, and push them to ECR.
3. Record that SHA in Parameter Store as the version to run.
4. If the server is on, deploy it: pull the images, run migrations, restart what
   changed. If it is off, it deploys that version the next time it starts.

**Security:** GitHub holds no AWS keys. It gets short-lived credentials through
OIDC, limited to this repository's `main` branch. SSH is closed; access is through
Systems Manager. Only Caddy is reachable from the internet.

**Backups:** daily disk snapshots, kept for seven. I tested a restore by attaching
a snapshot as a second disk and comparing its data with the live database.

**Cost:** the first bill, for part of December 2026, was $1.42 including tax. Most
of it ($1.15) was "EC2-Other", the category that includes disks and snapshots, which
cost money even while the server is off. The server's own hours were billed at $0;
AWS currently has a free trial for `t4g.small`. Without the trial, I estimate about
$4–5 for a full month with 40 hours of use, including the domain, compared with
$19–20 if it were always on. The server is started and stopped with `make aws-up`
and `make aws-down`, and stops itself after three idle hours.

[Design doc](docs/phase-5a-deploy-design.md), including the options I rejected and why.

## What is tested

The integration tests use a real PostgreSQL database and Go's race detector:

- 20 simultaneous sends to one room get `seq` 1 to 20, with no gaps or duplicates.
- Sending the same message twice stores it once and returns the original `seq`.
- A client that disconnects, misses messages and reconnects gets exactly the
  messages it missed.
- Slow clients are disconnected, and no goroutines are left behind.
- Clients that stop answering pings are removed; responsive ones are kept.
- Every open tab of a user receives each message.
- Typing events reach only the other members of the room and are rate limited.

## Known limits

- **One server.** Connections are tracked in memory, so a second server wouldn't
  know about them. Redis pub/sub is the planned fix.
- **Deploys drop connections for a few seconds.** Clients reconnect and catch up.
- **Not load tested yet**, so there are no performance numbers here.
- **No rate limiting** on signup, login or sending messages.
- **Up to a day of data could be lost** if the disk fails, because snapshots are daily.

## Running it locally

You need Go 1.26, Node 24, pnpm, Docker and
[golang-migrate](https://github.com/golang-migrate/migrate).

```bash
# Backend, on :8080
cd backend
cp .env.example .env
make db-up
make migrate-up
make run

# Frontend, on :3000 (in another terminal)
cd frontend
pnpm install
pnpm dev
```

To run the backend tests:

```bash
cd backend
make test-db   # once, creates the test database
make test
```

## API

All routes except `/signup` and `/login` need the session cookie.

| Method | Path | Notes |
|---|---|---|
| `POST` | `/signup` | Creates an account; does not log in |
| `POST` | `/login` | Sets the session cookie |
| `DELETE` | `/logout` | |
| `GET` | `/users/me` | |
| `GET` | `/users/search?q=` | Username prefix search |
| `GET` | `/rooms` | With last message and unread count |
| `POST` | `/room/{other_user_id}` | Opens a one-to-one room |
| `GET` | `/rooms/{room_id}/messages` | `?before=N` or `?after=N`, or neither for the newest; `limit` up to 100 |
| `POST` | `/rooms/{room_id}/read?seq=N` | Marks messages up to N as read |
| `GET` | `/ws` | WebSocket |

WebSocket messages are JSON: `{"type": ..., "payload": ...}`.

| Direction | Types |
|---|---|
| Client to server | `send`, `typing` |
| Server to client | `ack`, `message`, `typing`, `error` |

## Project layout

```
backend/
  cmd/server/           entry point and routes
  internal/handler/     HTTP handlers, auth middleware
  internal/messaging/   the send transaction
  internal/realtime/    WebSocket hub and connections
  internal/store/       generated by sqlc from queries/
  migrations/           database schema
frontend/               Next.js app
deploy/                 Docker Compose, Caddy, deploy script
infra/                  Terraform
scripts/                start and stop the server
docs/                   design docs
```

## Roadmap

- [x] **Single server:** accounts, rooms, messaging, history, reconnect and catch-up
- [x] **First AWS deployment:** Terraform, CI/CD, backups
- [ ] **Delivery guarantees:** more failure tests, such as the server dying mid-send
- [ ] **Multiple servers:** load test one server as a baseline, then Redis pub/sub and presence
- [ ] **Hardening:** rate limiting, and closing connections cleanly on shutdown
- [ ] **Scaled AWS setup:** ECS, load balancer, RDS, ElastiCache
