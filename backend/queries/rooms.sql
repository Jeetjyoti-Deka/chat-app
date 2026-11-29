-- name: GetRooms :many
SELECT
    rooms.id,
    rooms.last_seq,
    rooms.created_at,
    me.last_read_seq AS me_last_read,
    other.last_read_seq AS other_last_read,
    messages.seq,
    messages.sender_id,
    messages.body,
    messages.created_at as last_msg_created_at,
    messages.client_msg_id,
    rooms.last_seq - me.last_read_seq AS unread_count,
    other_user.id AS other_user_id,
    other_user.username
FROM rooms
LEFT JOIN messages
    ON messages.room_id = rooms.id
   AND messages.seq = rooms.last_seq
JOIN room_members AS me
    ON me.room_id = rooms.id
   AND me.user_id = $1
JOIN room_members AS other
    ON other.room_id = rooms.id
   AND other.user_id = CASE
       WHEN rooms.direct_lo = $1 THEN rooms.direct_hi
       ELSE rooms.direct_lo
   END
JOIN users as other_user
    ON other.user_id = other_user.id 
ORDER BY 
    COALESCE(messages.created_at, rooms.created_at) DESC,
    rooms.id ASC;


-- name: CreateRoom :one
INSERT INTO rooms (direct_lo, direct_hi)
VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
ON CONFLICT (direct_lo, direct_hi)
DO UPDATE SET direct_lo = EXCLUDED.direct_lo
RETURNING id;

-- name: CreateRoomMember :exec
INSERT INTO room_members (room_id, user_id)
VALUES ($1, $2)
ON CONFLICT (room_id, user_id) DO NOTHING;

-- name: GetRoomMemberIDs :many
SELECT user_id from room_members
WHERE room_id = @room_id;

-- name: MarkOwnMessageRead :exec
UPDATE room_members
SET last_read_seq = GREATEST(last_read_seq, @seq)
WHERE room_id = @room_id AND user_id = @sender_id;

-- name: MarkRoomRead :execrows
UPDATE room_members AS m
SET last_read_seq = GREATEST(m.last_read_seq, LEAST(@seq::bigint, r.last_seq))
FROM rooms AS r
WHERE r.id = m.room_id AND m.room_id = @room_id AND m.user_id = @user_id;

-- name: IsMember :one
SELECT EXISTS (
  SELECT 1 FROM room_members
  WHERE room_id = @room_id AND user_id = @user_id
);
