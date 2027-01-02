# Decisions (from planning session, 2026-10-18)

Working notes, not polished docs. Each phase's design doc will eventually supersede the relevant section here.

## Why this project exists

- Second deep project alongside `go-rate-limiter` (which is already public and is the current flagship). This one is not a replacement for it.
- A plain chat app is a saturated portfolio project. It is only worth building with depth on the hard parts: multi-instance fan-out, delivery/ordering guarantees, presence, slow clients, measured load numbers, and a real AWS deployment.
- It is also the vehicle for learning AWS (the `order-management-service-aws` project is parked, to be finished later).
- Target audience: interviewers at Go-first infra/platform companies who will ask "walk me through this for 45 minutes".

## How we work

- **The goal is understanding, not just a working app.** Every decision must have a "what / why / how" Jeet can explain without notes.
- **Each phase starts with a short design doc**: problem, 2–3 options, choice, trade-offs. Nothing gets built until the choice can be explained.
- **Jeet writes the core code**: WebSocket hub, cross-instance fan-out, message sequencing, and any other logic that is the point of the project. Claude explains, answers questions and reviews; it does not write these parts.
- **Claude may write boilerplate** (migrations, Terraform, CI config, wiring), and walks Jeet through it.
- **Every phase ends with proof**: a test, a benchmark number, or a working deployment, plus a README section.
- **Avoid the stall pattern**: several past projects stopped halfway. Ship the small first version (Phase 1 deployed on AWS) publicly before starting the harder phases.

## Repo layout

- Single git repo at the root (monorepo). The frontend's original history (25 commits, plus the previously uncommitted presence/type edits as a 26th) was rewritten under `frontend/` and is the root of this repo's history. `.gitattributes` forces LF.
- `frontend/` — Next.js app (moved from `C:\Users\jeetj\Desktop\chat_app_frontend\next-app`). Run `pnpm install`, since `node_modules` was not copied.
- `docs/` — one design doc per phase (`phase-N-design.md`).
- `backend/` — empty. Go. Rewritten from scratch; the original backend (`~/go_projects/chat_app` in an old WSL distro) is lost.
- The backend does the real work. **The frontend contract may be changed whenever the backend design needs it.**

## Current frontend contract (as found, before changes)

- Auth: `POST /signup {email, username, password}`, `POST /login {email, password}`, `POST /logout`. Cookie session (`credentials: "include"`). A 401 triggers a global `unauthorized` event.
- Errors: JSON `{error: string}`.
- Users: `GET /users/me` returns a `User`; `GET /users/search?q=` returns `{users}`. `User = {id, username, email?, isOnline, lastSeen?}`.
- Rooms: `GET /rooms` returns `{rooms: RoomPreview[]}`, where `RoomPreview = {roomId, otherUser, lastMessage|null, unreadCount}`. `POST /rooms/direct {userId}` returns `{room}`. Only one-to-one rooms exist.
- History: `GET /rooms/{id}/messages` returns `{messages, limit, offset}`. `lib/api/messages.ts` is a dead duplicate of this.
- WebSocket: `ws://localhost:8080/ws?room=<id>` (hard-coded). One socket per active room.
  - Client sends `{type: "chat"|"type", senderId, timestamp, payload}`.
  - Server sends `chat` (`payload.text`), `type` (typing), and `presence_update` (`payload.isOnline`, keyed by `senderId`).
- API base: `NEXT_PUBLIC_API_URL`, default `http://localhost:8080`.

## Problems found in the contract (to fix)

1. **The client sends `senderId` and `timestamp`.** The server must take the sender from the session and set the time itself, never trusting the client's values.
2. **History fetch races the WebSocket connection**, so a message arriving in between can be duplicated or lost. Fix: per-room message IDs that always increase, plus "give me everything after N".
3. **No reconnect logic**, so a dropped connection silently stops messages. Fixed by the same catch-up mechanism.
4. **Offset paging is wrong for chat**, because new messages shift the offsets. Page by message ID instead.
5. **Hard-coded `ws://localhost`.** It needs to be configurable and use `wss://` behind the AWS load balancer. Cookie auth on the WebSocket handshake also brings up CORS/Origin checks and cookie `SameSite` settings.
6. **Typing and presence events are temporary.** Keep them in Redis or memory and never write them to Postgres. The design doc must explain why.

## Phases

0. **Contract and data model**: Postgres schema, event formats, decision log. *Start with how message IDs work, because Phases 2 and 3 depend on it.*
1. **Version 1 on a single server**: auth, rooms, history, a WebSocket hub with read and write goroutines per connection. Fixes problems 1, 2 and 4.
2. **Delivery guarantees**: per-room message IDs, catch-up after reconnect, handling duplicate sends from the client (idempotency).
3. **Multiple servers**: fan-out through Redis pub/sub; presence and typing in Redis.
4. **Load testing**: concurrent connections (target around 10k), latency percentiles (p50/p99), memory per connection, what breaks first.
5. **AWS**: Terraform, ECS behind a load balancer configured for WebSockets, ElastiCache, RDS, CI/CD, monthly cost written in the README.
6. **Hardening**: per-user rate limiting using `go-rate-limiter`, slow-client handling and backpressure, graceful shutdown.

Small first version to ship: **Phase 1 deployed on AWS** (Phase 5's infrastructure, kept minimal).

## Status

- [x] Planning done, repo created, frontend moved.
- [x] Root git repo created, frontend history folded in (2026-10-19).
- [x] Message IDs decided: per-room gap-free `seq`, assigned under the room row lock in the insert transaction (option B). See `docs/phase-0-design.md` §1.
- [x] Phase 0 design doc agreed; all §8 items confirmed as written (2026-10-19).
- [x] Phase 1 started. Jeet owns all HTTP handlers, queries, the send transaction and the hub; Claude scaffolded the module (`net/http` mux, pgx, sqlc, golang-migrate, slog, compose). See `docs/phase-1-design.md`.
- [x] Auth routes, room creation, WebSocket upgrade; hub keyed by user with a set of connections per user (multi-tab).
- [x] Send transaction: `internal/messaging` `Service.SaveMessage` (seq under room lock, idempotent on `clientMsgId`, `ErrNotMember`). Proven by `TestConcurrentSends` and `TestDuplicatedSend` against a separate `chat_test` DB (`make test-db`, `internal/testdb`) (2026-11-08).
- [x] Outbound path decided: 64-frame `send` buffer, non-blocking `Enqueue`, kick slow clients with close code `4001`, 5 s write timeout, `UpgradeWS` owns cleanup (every trigger ends in `ReadPump` returning), close-code table, and the client rule "every close means reconnect unless the code says don't". See `docs/phase-1-design.md` §3.1 (2026-11-09).
- [x] Outbound path built: `Client.send`, `Enqueue`, `kick`, `WritePump`; connection lifecycle moved into `Hub.Serve`. Outbound tests pass with `-race` (delivery, multi-tab, kick, cleanup) (2026-11-16).
- [x] Sending wired into the WebSocket: read pump decodes `send`, `handleSend` validates, calls `SaveMessage`, acks the sender, broadcasts `message` to members' other connections (2026-11-15).
- [x] History endpoint (`before`/`after`), `POST /rooms/{id}/read` (`MarkRoomRead`), reconnect catch-up proven end to end by `TestReconnectCatchUp` (§4) (2026-12-01).
- [x] Frontend moved to the new contract: one socket per tab, `send`/`ack`/`error`/`message` frames, pending sends resent with the same `clientMsgId`, catch-up with `?after=` after every open, unread = `last_seq − last_read_seq`. Presence/typing removed until Phase 3. CORS middleware (`internal/cors`), `GET /users/me`, `GET /users/search` (prefix match, LIKE wildcards escaped, limit 20) (2026-12-01).
- [x] Deploy target for the first public version: **one EC2 instance** (to be designed in `docs/phase-5a-deploy-design.md`). Move to ECS Fargate with multiple instances later, alongside Phase 3 (2026-12-01).
- [x] Server heartbeat: `Client.PingTicker` pings every 20 s, 10 s pong timeout, `CloseNow` on failure so cleanup runs through `ReadPump` as usual; timings on the `Hub`. Proven by `heartbeat_test.go` (`-race`). `UpgradeWS` now uses `cfg.AllowedOrigins`. See `docs/phase-1-design.md` §3.2 (2026-12-01).
- [x] Pre-deploy backend fixes: session cookie uses `cfg.CookieSecure`; duplicate email/username at signup returns 409 (2026-12-04).
- [x] Deploy design accepted, all recommended options: one EC2 `t4g.small` running Docker Compose (Caddy, Next.js, Go, Postgres), ECR, GitHub OIDC → SSM deploys, Parameter Store secrets, daily EBS snapshots, Terraform. The instance runs only during sessions (`make aws-up`/`aws-down`; CI deploys only if it is running, otherwise it deploys on next boot). See `docs/phase-5a-deploy-design.md` (2026-12-04).
- [x] Deploy build order steps 2–3: backend Dockerfile (distroless server + `migrate` target with baked-in migrations), frontend Dockerfile (Next.js standalone, `NEXT_PUBLIC_API_URL` build arg), `deploy/compose.yaml` + Caddyfile. Whole stack runs locally on `*.chat.localhost` with Caddy's local CA; signup/login, cookie flags, `wss://` upgrade and the Origin check verified through Caddy (2026-12-08).
- [x] CI job 1 (`.github/workflows/ci.yml`): backend gofmt, vet, staticcheck, `sqlc diff`, migrations up/down/up and `go test -race` against a Postgres service; frontend lint and build. Every action pinned to a commit SHA. Green on `main` (2026-12-09).
- [x] AWS account (build step 1): root MFA, $5/$10 budgets, Cost Anomaly Detection, Identity Center user with AdministratorAccess, CLI SSO profile `chat`, region `ap-south-1`. The account has **no credits**, so every cost is real (2026-12-09).
- [x] Domain `jeetdev.com` at Cloudflare; hostnames `chat.jeetdev.com` and `api.chat.jeetdev.com`. **No Elastic IP**: `make aws-up` updates Cloudflare DNS with the new IP, bringing the estimate to about $4–5 a month. See `docs/phase-5a-deploy-design.md` §3, §10, §11, decision J (2026-12-12).
- [x] Terraform and the first manual deploy (build step 5): S3 state bucket (by hand), Terraform for the §7 resources, instance booted, images pushed to ECR, files sent with SSM Run Command, `.env` written on the box from Parameter Store, `migrate up` then `up -d`. Verified: real Let's Encrypt certificates for both hosts, signup/login, two browsers chatting over `wss://`, instance stops cleanly. Idle alarm lengthened to 3 hours after it stopped the instance mid-session. `t4g.small` start failed with `InsufficientInstanceCapacity` for several days; fallback is another arm64 type for that session (design doc §11) (2026-12-28).
- [x] Build step 6 written: `deploy/deploy.sh` (tag from `/chat/deploy/image-tag`, `.env` from Parameter Store, pull → migrate → `up -d`), `chat-deploy.service` for deploy-on-boot, `make aws-up`/`aws-down`. `compose.yaml` and the `Caddyfile` reach the box inside a fourth image, `chat-deploy`, tagged with the same SHA as the others (2026-12-29).
- [x] CI job 2 (build step 7): on push to `main`, after lint and tests, build four arm64 images, push to ECR, record the SHA, deploy over SSM if the instance is running. GitHub logs in through OIDC, with a role limited to this repo's `main` branch (`infra/github.tf`; the `sub` claim uses GitHub's newer format with owner and repo IDs). Runs on `main` queue and are never cancelled. Verified with the instance on: two pushes deployed automatically (2026-12-30).
- [x] Deploy-on-boot proven: pushed `10d3ec7` with the instance off (CI skipped the deploy), and `make aws-up` brought the box up on that version (2027-01-02).
- [x] **`v1.0` defined** as Phase 1 on AWS, a backup restore drill, README with real costs, and a demo video. Later phases come after v1 (2026-12-31). The load test was briefly part of v1; it is deferred to the start of the multi-server phase, where a single-server run gives the baseline to compare against (2027-01-02).
- [x] Backup restore drill: a daily snapshot restored to a second volume and opened with a throwaway Postgres. Row counts and newest message matched the live database, and every room's `last_seq` equalled its message count. The snapshot came from a cleanly stopped instance, so crash recovery was not exercised. See `docs/phase-5a-deploy-design.md` §4 (2027-01-02).
- [x] `deploy.sh` updates itself and `chat-deploy.service` on the box: each deploy copies both out of the `chat-deploy` image, and the new script is used from the next deploy. Installed by hand one last time (2027-01-02).
- [x] **`v1.0` released:** README rewritten with the real December bill, demo video added, tag `v1.0` (2027-01-02).
- [ ] **Next, after v1:** the multi-server phase, starting with a design doc and a single-server load test as the baseline.
