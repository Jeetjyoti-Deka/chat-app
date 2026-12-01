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

### 3.1 Outbound path and slow clients (decided, 2026-11-09)

Answers the "who owns closing" and "buffer full" questions above. Library in use: `coder/websocket` v1.8.15.

**Outbound buffer.** Each `Client` has `send chan []byte` with **64 slots (frames, not bytes)**. Frames are marshalled once per broadcast, and the same `[]byte` is queued to every recipient. Nothing except the write pump calls `Conn.Write`. All outbound traffic (acks, broadcasts, and later presence/typing) goes through a non-blocking `Enqueue`.

- *Why 64:* it absorbs a burst (several busy rooms flushing at once) without kicking a healthy client. It is a guess until Phase 4 measures it.
- *Memory:* the fixed cost is 64 slice headers × 24 B ≈ 1.5 KB per connection (≈ 15 MB at 10k connections). Frame bytes are held only while queued. The worst case for a single slow client is 64 × max frame size. That is bounded by the text-length cap in validation and by `Conn.SetReadLimit` on inbound frames.
- *Not counted above:* two goroutine stacks and the library's read/write buffers per connection. Phase 4 measures the real total.

**Buffer full: disconnect the client.**

| Option | Problem |
|---|---|
| Block until there is room | A slow recipient stalls whoever is broadcasting (the sender's read pump), so one bad network hurts healthy users. |
| Drop the frame | The client gets a gap in `seq` and never knows about it. |
| **Disconnect (chosen)** | Safe because of per-room gap-free `seq`: the client reconnects and fetches `after=lastSeq`. "Too slow" becomes "reconnect and catch up". |

**Write timeout: 5 s** per `Write` (named constant `writeTimeout`). Without it, a dead TCP peer with a full kernel buffer would block the write pump forever. In `coder/websocket`, a write timeout hard-closes the connection, which is what we want.

**Don't close `send`.** Any read pump can enqueue (the hub is mutex-based, with no single sending goroutine). Closing the channel while another goroutine sends to it panics. Shutdown is signalled by closing the connection and cancelling the context, never by closing the channel.

**Close ownership: the handler goroutine (`UpgradeWS`) owns cleanup. Everything else only triggers it, and every trigger ends in `ReadPump` returning.**

`coder/websocket` allows `Close` to be called concurrently with anything, and closing the connection makes a blocked `Read` return an error. So every exit path becomes: close the connection → `Read` fails → read pump returns → handler cleans up.

| Trigger | Noticed by | Action |
|---|---|---|
| Client closes the tab / network error | read pump (`Read` errors) | returns |
| Write error or 5 s timeout | write pump | returns. The timeout hard-closes the connection, so `Read` fails |
| Slow consumer (buffer full) | `Enqueue`, on the *sender's* goroutine | `client.kick(4001, "slow consumer")` |
| Peer silently gone (no FIN, no close frame) | ping ticker: no pong within 10 s | `Conn.CloseNow()`, so `Read` fails (see "Heartbeat" below) |
| Server shutdown | `r.Context()` cancelled | `Read` fails (hard close; Phase 6 adds a proper `1001`) |

`kick(code, reason)` is guarded by a `sync.Once` and runs `Conn.Close(code, reason)` **in a new goroutine**. `Close` can take up to 10 s (5 s to write the close frame, 5 s waiting for the peer's reply), and `Enqueue` runs on someone else's read pump, so it must never block.

*Why not kick by cancelling the context:* in `coder/websocket`, cancelling the context passed to `Read` hard-closes the connection with **no close frame** (`conn.go`, `setupReadTimeout`). The client would always see `1006` instead of `4001`.

Handler cleanup order, after `ReadPump` returns:

1. `hub.RemoveClient(client)`, so no new frames are queued to this client.
2. `cancel()` the connection context, so the write pump and the ping ticker stop. Their per-write and per-ping timeout contexts derive from this one, so a write or ping in progress is interrupted too.
3. Wait for the write pump and the ping ticker to exit (`sync.WaitGroup`), so no goroutine outlives its connection.
4. `Conn.CloseNow()` as a safety net (a no-op if already closed).

The pumps and the ping ticker never touch the hub and never clean up. They return, or close the connection (`kick`, `CloseNow`).

**Close codes (server → client contract).** The 4000–4999 range is reserved for applications.

| Code | Meaning | Client action |
|---|---|---|
| `1000` | Normal close (client logged out / navigated away) | nothing |
| `1001` | Server going away (deploy, shutdown) | reconnect |
| `4001` | Slow consumer, kicked | reconnect + catch up |
| `4401` | Session invalid or expired | **don't** reconnect; go to login |
| `1006` | Abnormal: connection died with no close frame | reconnect + catch up |

**Client rule: every close means reconnect, unless the code says don't (`1000`, `4401`).** The client must not reconnect only on `4001`. A slow client's network is jammed by definition, so the close frame may never arrive. `Close` gives up after its timeout, and the browser sees `1006`. The code helps logging and UX; correctness does not depend on it.

**Reconnect procedure (frontend; fixes problem 3 from DECISIONS.md):**

1. Back off exponentially with jitter (e.g. 0.5 s, 1 s, 2 s… capped at 30 s, ± random), so 10k clients kicked by a deploy don't all reconnect at once.
2. **Open the socket first**, then for each room fetch `GET /rooms/{id}/messages?after=<lastSeq>`. Fetching first would lose any message committed between the fetch and the connect. Connecting first can only produce duplicates, and the client drops anything with `seq <= lastSeq`. Duplicates are harmless; gaps are not.

### 3.2 Heartbeat (decided and built, 2026-12-01)

**Problem.** If a peer disappears without a FIN/RST (Wi-Fi drops, laptop sleeps, a NAT or load balancer forgets the connection), no close frame arrives and `Read` blocks forever. The client stays in the hub, its buffer slowly fills, and nobody notices. Separately, the AWS ALB (and many NATs) drop connections that are idle for 60 s by default, so a quiet chat would be cut off for no reason. A clean close (tab closed, logout) is *not* this case: it sends a close frame and `Read` returns at once.

**Design.** The server pings every connection on a ticker; a missing pong means the peer is gone.

- **Interval 20 s, pong timeout 10 s** (`defaultPingInterval`, `defaultPongTimeout` in `realtime/client.go`). 20 s keeps traffic well inside the 60 s idle limit. Worst-case detection of a dead peer is 20 + 10 = **30 s**.
- **Its own goroutine per connection** (`Client.PingTicker`, started by `Hub.Serve` next to `WritePump`). Not a ticker case inside `WritePump`: `Ping` blocks until the pong arrives (up to 10 s), which would hold up every queued frame for that client. Cost: a third goroutine per connection (a few KB of stack; Phase 4 measures it). Pinging while `WritePump` writes is safe because `coder/websocket` serializes frame writes internally.
- **On failure: `Conn.CloseNow()`, then return.** `Ping` returning an error does **not** close the connection in `coder/websocket` (`conn.go`, `ping`: it only returns `failed to wait for pong`), so without the close the dead connection would stay registered with no heartbeat at all. `CloseNow` makes the blocked `Read` fail, so cleanup goes through the same path as every other trigger. No close handshake: the peer is unreachable, so `Close` would only wait out its timeouts. The client, if it ever sees anything, sees `1006` and reconnects.
- **Pongs need a reader.** `Ping` only completes while something is calling `Read` on the connection, because the pong is processed by the reader. `ReadPump` always is.
- **Client side: nothing to do.** Browsers answer pings automatically and don't expose them to JS.
- **Timings live on the `Hub`** (`pingInterval`, `pongTimeout`, set from the defaults in `New`), not in package variables, so tests can shorten them on their own hub without racing goroutines from other tests.

## 4. Proof

- [x] Integration test against real Postgres: concurrent sends to one room produce `seq` 1..N with no gaps or duplicates.
- [x] Test: resending the same `clientMsgId` returns the same `seq`, and `last_seq` does not move.
- [x] Outbound path tests (`httptest` server + `websocket.Dial`, run with `-race`): an enqueued frame is delivered; two tabs for the same user both receive it; a client that never reads gets kicked (`Enqueue` returns false, the client is removed from the hub, the connection is closed); after a client disconnects, the hub no longer has it and no pump goroutine leaks.
- [x] Test: disconnect, send messages from another client, reconnect with `after=lastSeq`, and get exactly the missed ones (`TestReconnectCatchUp`, end to end through real HTTP and WebSocket).
- [x] Heartbeat tests (`-race`, 100 ms timings): a client that answers pings survives several cycles; a client that stops answering is detected and removed within interval + timeout, and `Serve` returns, so no goroutine leaks.
- [x] README section.
