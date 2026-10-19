-- Schema from docs/phase-0-design.md §4.

CREATE TABLE users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email          text NOT NULL,
    username       text NOT NULL,
    password_hash  text NOT NULL,
    last_seen_at   timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT username_format CHECK (username ~ '^[a-zA-Z0-9_]{3,32}$')
);
CREATE UNIQUE INDEX users_email_key    ON users (lower(email));
CREATE UNIQUE INDEX users_username_key ON users (lower(username));
CREATE INDEX users_username_prefix     ON users (lower(username) text_pattern_ops);

CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE rooms (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        text NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct')),
    last_seq    bigint NOT NULL DEFAULT 0,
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
CREATE INDEX room_members_user_id ON room_members (user_id);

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
