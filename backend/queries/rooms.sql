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

