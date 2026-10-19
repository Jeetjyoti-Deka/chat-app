# Phase 0: Contract and data model

Status: **draft, 2026-10-19**. Decisions marked ⚠️ are my calls and need Jeet's sign-off (see the end of this doc).

This phase decides how messages are identified and ordered, the Postgres schema, and the HTTP + WebSocket contract between frontend and backend. No code is written in this phase. Phases 1–3 build on it, so the message ID decision comes first.

---

## 1. Message IDs

### Problem

A message ID has three jobs:

1. **Ordering.** Everyone in a room sees the same order.
2. **Catch-up cursor.** On reconnect a client asks "everything after N" and must miss nothing.
3. **Paging cursor.** "50 messages before N" when scrolling up. Offsets break here because new messages shift them.

Job 2 sets the real requirement: **once a client has seen N, every message ≤ N must already be committed and visible.**

### Options

| Option | How it works | Why it fails or works |
|---|---|---|
| A. Global `BIGSERIAL` | One Postgres sequence for all messages | Numbers are handed out at insert time but transactions commit in any order. T1 takes 100, T2 takes 101 and commits first, a client reads "after 99", gets 101 and moves its cursor past 100. When 100 commits, it is never fetched. Rollbacks also leave gaps, so a gap means nothing. A Go mutex around the insert fixes this on one server only; two servers don't share the mutex. |
| **B. Per-room counter in the same transaction** | `rooms.last_seq` is incremented with `UPDATE ... RETURNING` and the message is inserted with that number, in one transaction | The `UPDATE` takes a row lock on the room, so writers to the same room are serialised **in the database**, which all servers share. Commit order equals seq order. A rolled-back transaction also rolls back its increment, so there are **no gaps**. |
| C. Redis `INCR` per room | Counter in Redis, message in Postgres | Two sources of truth. `INCR` succeeds and the insert fails: a gap. Two servers can still commit out of order (A's problem). Losing Redis data can send the counter backwards. |
| D. Time-sortable IDs (UUIDv7 / ULID / Snowflake) | Generated per server, no coordination | Clock skew between servers, gaps, and the same commit-order race as A. Fine for uniqueness, unsafe as a cursor. |

### Choice: B

Each message is identified by **`(room_id, seq)`**, with `seq` = 1, 2, 3, … per room and no gaps.

What this gives us:

- **Correct catch-up.** "After N" can never skip a message that is still being committed.
- **Gap detection on the client.** If a client holds 5 and receives 7, it knows 6 exists and fetches it.
- **Cheap cursors.** The primary key `(room_id, seq)` is exactly the index both "after N" and "before N" need. Each one is a single index range scan.
- **A free unread count.** `unread = rooms.last_seq - room_members.last_read_seq`. No `COUNT(*)`, because the numbers are dense.

### Trade-off

All writes to one room go through one row lock, so a room's write throughput is bounded by how fast one transaction can commit. That is roughly hundreds to low thousands of messages per second per room, depending on commit latency.

- **Why it's fine here:** rooms are one-to-one. Two people cannot type faster than one row lock can handle, and different rooms never contend with each other.
- **When to revisit:** large channels (thousands of members, many senders). Options then would be batching several messages per lock, or a dedicated sequencer per room that hands out numbers from memory and is fenced by leases. Neither is needed for this project, but say this in interviews.

### Rules that follow

- **Order by `seq`, never by `created_at`.** `now()` is the transaction *start* time, so a transaction that waited on the lock can get an earlier timestamp than the one before it. `created_at` is for display only.
- **A failed send must roll back the whole transaction**, including the increment. Never "increment, then try the insert, then carry on if it fails", because that creates a gap.
- **Persist, then broadcast.** A message is only fanned out after `COMMIT`, carrying its `seq`. Nothing is sent to clients that isn't in the database.

### Send transaction (outline, Jeet implements)

```
BEGIN
  UPDATE rooms SET last_seq = last_seq + 1
   WHERE id = $room
     AND EXISTS (SELECT 1 FROM room_members WHERE room_id = $room AND user_id = $sender)
  RETURNING last_seq                      -- no row → not a member → rollback, 403
  INSERT INTO messages (room_id, seq, sender_id, client_msg_id, body) VALUES (...)
                                          -- unique violation on client_msg_id → duplicate:
                                          --   ROLLBACK (undoes the increment), look up the
                                          --   existing message, ack with its seq
  UPDATE room_members SET last_read_seq = <seq>
   WHERE room_id = $room AND user_id = $sender   -- your own message isn't unread for you
COMMIT
→ broadcast
```

The lock is taken first, so two duplicate sends of the same `client_msg_id` are serialised. The second one blocks on the room row, then hits the unique constraint once the first has committed.

---

## 2. Delivery protocol

### Idempotent sends (problem 1 + Phase 2)

- The client generates `clientMsgId` (a UUID) when the user presses send, and keeps it for every retry of that message.
- The server takes the sender from the session and the time from the database. The client's `senderId` and `timestamp` fields are removed from the contract.
- `UNIQUE (room_id, sender_id, client_msg_id)` makes a retry harmless. The server replies with an `ack` carrying the original `seq`.

### Client sync algorithm (problems 2 + 3)

The client keeps `lastSeq` per room, meaning "I hold everything up to here with no holes".

On **connect or reconnect**:

1. Open the WebSocket first, and buffer incoming `message` events.
2. Then `GET /rooms/{id}/messages?after=<lastSeq>` and repeat while `hasMore`.
3. Merge the buffer and the fetched messages, drop any `seq` ≤ `lastSeq`, and apply them in order.

Opening the socket *before* fetching means a message sent in between arrives at least once (possibly twice, which is deduped) instead of zero times.

On **each `message` event**:

- `seq ≤ lastSeq` → duplicate, drop it.
- `seq == lastSeq + 1` → append it, then `lastSeq++`.
- `seq > lastSeq + 1` → gap. Buffer it and fetch `after=lastSeq`.

This last rule also covers out-of-order delivery. Two commits in the same room can be broadcast by different goroutines (or, from Phase 3, different servers) in either order. The client never relies on the order of arrival, only on `seq`.

**Resend:** messages that are still pending (no ack) are resent with the same `clientMsgId` after a reconnect.

---

## 3. WebSocket topology ⚠️

**Change: one socket per user, carrying all their rooms.** The current frontend opens one socket per active room.

| | One socket per room (current) | **One socket per user** |
|---|---|---|
| Sidebar updates for other rooms (last message, unread count) | Impossible. Nothing is listening for those rooms. | Free |
| Presence ("online" = at least one connection) | Murky: online in which room? | Natural |
| Connections at 10k users (Phase 4) | Up to one per open room | One per tab |
| Server work | Subscribe the connection to one room | Route every event by `roomId`, and fan out to all members' connections |

The server decides which rooms a connection may see from membership. It never trusts a `roomId` from the client without checking membership.

How the hub routes messages (by room or by user, and how a new room becomes visible to an open connection) is a **Phase 1 design question for Jeet**, not decided here.

---

## 4. Postgres schema

```sql
CREATE TABLE users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email          text NOT NULL,
    username       text NOT NULL,
    password_hash  text NOT NULL,                  -- argon2id (golang.org/x/crypto/argon2)
    last_seen_at   timestamptz,                    -- written on the last disconnect; see §6
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT username_format CHECK (username ~ '^[a-zA-Z0-9_]{3,32}$')
);
CREATE UNIQUE INDEX users_email_key    ON users (lower(email));
CREATE UNIQUE INDEX users_username_key ON users (lower(username));
-- user search: prefix match on username. A trigram index (pg_trgm) only if substring search is wanted.
CREATE INDEX users_username_prefix ON users (lower(username) text_pattern_ops);

CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,                 -- sha256(token); the raw token only lives in the cookie
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE rooms (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        text NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct')),
    last_seq    bigint NOT NULL DEFAULT 0,         -- §1: the per-room counter, also the row lock
    -- one direct room per pair of users: store the pair sorted so (a,b) and (b,a) collide
    direct_lo   uuid REFERENCES users(id),
    direct_hi   uuid REFERENCES users(id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT direct_pair CHECK (kind <> 'direct' OR (direct_lo IS NOT NULL AND direct_lo < direct_hi)),
    CONSTRAINT direct_pair_key UNIQUE (direct_lo, direct_hi)
);

CREATE TABLE room_members (
    room_id        uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_seq  bigint NOT NULL DEFAULT 0,
    joined_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_members_user_id ON room_members (user_id);   -- "my rooms"

CREATE TABLE messages (
    room_id        uuid   NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    seq            bigint NOT NULL,
    sender_id      uuid   NOT NULL REFERENCES users(id),
    client_msg_id  uuid   NOT NULL,
    body           text   NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, seq),
    CONSTRAINT messages_idempotency UNIQUE (room_id, sender_id, client_msg_id)
);
```

Notes:

- **No surrogate message ID.** `(room_id, seq)` *is* the identity. A second UUID would be one more thing to keep consistent, and nothing needs it.
- **Direct rooms are idempotent.** `POST /rooms/direct` does `INSERT ... ON CONFLICT (direct_lo, direct_hi) DO NOTHING` and then reads the room back. Two users clicking "new chat" at the same moment end up in the same room.
- **The room's last message** is a primary key lookup on `(room_id, last_seq)`. There is no `ORDER BY ... LIMIT 1` per room, and no denormalised copy that can drift.
- **Sessions are stored as hashes**, so a database leak doesn't hand out live sessions. They live in Postgres rather than Redis because Postgres is already shared across servers, and the session check costs one primary key read per request/handshake.
- **Not here:** typing and online status. See §6.

---

## 5. HTTP API

Changes from the current contract are in **bold**.

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `/signup` | `{email, username, password}` | `{user}` + session cookie |
| POST | `/login` | `{email, password}` | `{user}` + session cookie |
| POST | `/logout` | – | 204, deletes the session row |
| GET | `/users/me` | – | `User` |
| GET | `/users/search?q=` | – | `{users}` (prefix match, excludes self, limit 20) |
| GET | `/rooms` | – | `{rooms: RoomPreview[]}`, sorted by last activity |
| POST | `/rooms/direct` | `{userId}` | `{room: RoomPreview}` (idempotent) |
| GET | `/rooms/{id}/messages` | **`?before=<seq>&limit=50`** (no `before` = newest page) | **`{messages, hasMore}`**, ascending by `seq` |
| GET | `/rooms/{id}/messages` | **`?after=<seq>&limit=200`** (catch-up) | **`{messages, hasMore}`**, ascending by `seq` |
| POST | **`/rooms/{id}/read`** | **`{seq}`** | 204. Sets `last_read_seq = GREATEST(last_read_seq, seq)`, so it only moves forward |

- Errors stay `{error: string}`. **Add `code`** (e.g. `not_member`, `rate_limited`) so the client can branch on the code instead of parsing the message text.
- `limit` is capped by the server. `before` and `after` together → 400.
- `lib/api/messages.ts` (the dead duplicate) is deleted when the frontend is updated.

**Types:**

```ts
type User = { id: string; username: string; email?: string; isOnline: boolean; lastSeen?: string };

type ChatMessage = {
  roomId: string;
  seq: number;            // bigint in Postgres; safe in JS up to 2^53
  senderId: string;
  clientMsgId: string;
  text: string;
  createdAt: string;      // ISO 8601, server time
};

type RoomPreview = {
  roomId: string;
  otherUser: User;
  lastMessage: ChatMessage | null;
  lastSeq: number;        // NEW: where catch-up starts
  unreadCount: number;    // last_seq - last_read_seq
};
```

---

## 6. WebSocket contract

**URL:** `${NEXT_PUBLIC_WS_URL}/ws` (e.g. `ws://localhost:8080/ws` in dev, `wss://api.<domain>/ws` behind the load balancer). There is no `?room=`; one socket per user (§3).

**Envelope** (both directions): `{ "type": string, "payload": object }`. In Go this is decoded in two steps: unmarshal into `{Type string; Payload json.RawMessage}`, then switch on `Type` and unmarshal the payload into the concrete struct.

**Client → server**

| type | payload | notes |
|---|---|---|
| `send` | `{roomId, clientMsgId, text}` | no `senderId`, no `timestamp` |
| `typing` | `{roomId, isTyping}` | sent at most every 3 s while typing |

**Server → client**

| type | payload | to whom |
|---|---|---|
| `message` | `ChatMessage` | every connection of every member of the room, including the sender's other tabs |
| `ack` | `{clientMsgId, roomId, seq, createdAt}` | the sending connection, including for duplicate sends |
| `typing` | `{roomId, userId, isTyping}` | the other members' connections |
| `presence` | `{userId, isOnline, lastSeen?}` | users who share a room with `userId` |
| `error` | `{code, message, clientMsgId?}` | the connection that caused it |

### Handshake security (problem 5)

- **Auth:** the session cookie is sent with the upgrade request. The server resolves the user from it before upgrading, and rejects the upgrade with 401 if it can't.
- **Origin check is mandatory.** Browsers attach cookies to cross-site WebSocket handshakes, and CORS does not apply to WebSockets. Without an `Origin` allow-list, any website a logged-in user visits could open a socket as them (*cross-site WebSocket hijacking*).
- **Cookie:** `HttpOnly; Secure` (in production); `SameSite=Lax`; `Path=/`. The frontend and API will share a registrable domain (`app.x.com` and `api.x.com`, or `localhost:3000` and `localhost:8080` in dev). These count as the same *site*, so `Lax` cookies are sent. If they ever end up on different sites, this needs `SameSite=None` plus CSRF protection, so avoid that.

---

## 7. Temporary state: typing and presence (problem 6) ⚠️

**Typing** is never stored, anywhere.
- It is fire-and-forget: the server receives it and fans it out.
- Receivers clear the indicator after 5 s without a refresh, so a lost `isTyping:false` can't leave someone "typing" forever.

**Online/offline** is kept in memory in Phase 1 (connection count per user; online = count > 0) and in Redis in Phase 3.

**Why not Postgres:**
- Typing events arrive several times a second per active user, and the data is worthless seconds later.
- Writing them would make Postgres do WAL writes, replication traffic and vacuum work for data nobody will ever read again. It would also put that load on the same database whose row locks set message throughput (§1).
- Losing this state is harmless. It rebuilds itself within seconds.

**One exception: `users.last_seen_at`.** "Last seen 3 days ago" must survive a restart, so it is written to Postgres **once, when a user's last connection closes**. That's one write per session, not per event. ⚠️ If you'd rather keep this rule absolute, `lastSeen` can be dropped, or moved to Redis with persistence in Phase 3.

**Phase 3 preview:** with several servers, a server crash never runs its disconnect handlers. Presence in Redis therefore needs heartbeats and TTLs, not counters that are only ever decremented. Note this for the Phase 3 doc.

---

## 8. Decisions to confirm ⚠️

1. **One WebSocket per user** instead of one per room (§3). This drives the most frontend changes.
2. **`last_seen_at` in Postgres**, written once per disconnect (§7).
3. **Sessions in Postgres** rather than Redis or JWT (§4). JWTs would avoid the database read, but logout and revocation get hard. That's an interview talking point either way.
4. **argon2id** for passwords. bcrypt would also be acceptable; argon2id is OWASP's first choice.
5. **4000-character** message limit, and **prefix-only** user search.

## Proof for this phase

- This doc is agreed and every ⚠️ item is resolved.
- `DECISIONS.md` Status is updated.
- Can be explained without notes: why A fails, why B is gap-free even across servers, and the client sync algorithm.
