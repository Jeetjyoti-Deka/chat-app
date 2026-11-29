-- name: UpdateLastSeq :one
UPDATE rooms SET last_seq = last_seq + 1
WHERE id = @room_id AND EXISTS (SELECT 1 FROM room_members WHERE room_id = @room_id AND user_id = @sender_id)
RETURNING last_seq;

-- name: InsertMessage :one
INSERT INTO messages (room_id, seq, sender_id, client_msg_id, body)
VALUES (@room_id, @seq, @sender_id, @client_msg_id, @body)
RETURNING created_at;

-- name: FindMessageByClientMsgID :one
SELECT room_id, seq, created_at, client_msg_id FROM messages
WHERE room_id = @room_id AND sender_id = @sender_id AND client_msg_id = @client_msg_id;

-- name: GetMessagesBefore :many
SELECT * from messages
WHERE room_id = @room_id AND seq < @before
ORDER BY seq DESC
LIMIT @message_limit;

-- name: GetMessagesAfter :many
SELECT * FROM messages
WHERE room_id = @room_id AND seq > @after
ORDER BY seq ASC
LIMIT @message_limit;

