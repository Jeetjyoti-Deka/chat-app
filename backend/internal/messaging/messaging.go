package messaging

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgerrcode"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Service struct {
	pool *pgxpool.Pool
	repo *store.Queries
}

func NewService(pool *pgxpool.Pool, repo *store.Queries) *Service {
	return &Service{
		pool: pool,
		repo: repo,
	}
}

type SaveResult struct {
	Seq         int64
	CreatedAt   time.Time
	IsDuplicate bool
}

type SaveMessageParams struct {
	RoomID      uuid.UUID
	SenderID    uuid.UUID
	ClientMsgID uuid.UUID
	Text        string
}

var ErrNotMember = errors.New("messaging: not a member")

// RoomMemberIDs returns the user IDs of everyone in the room.
func (s *Service) RoomMemberIDs(ctx context.Context, roomID uuid.UUID) ([]uuid.UUID, error) {
	return s.repo.GetRoomMemberIDs(ctx, roomID)
}

func (s *Service) SaveMessage(ctx context.Context, params SaveMessageParams) (SaveResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return SaveResult{}, fmt.Errorf("could not begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	qtx := s.repo.WithTx(tx)

	seq, err := qtx.UpdateLastSeq(ctx, store.UpdateLastSeqParams{RoomID: params.RoomID, SenderID: params.SenderID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return SaveResult{}, ErrNotMember
		}
		return SaveResult{}, fmt.Errorf("update last seq error: %w", err)
	}

	createdAt, err := qtx.InsertMessage(ctx, store.InsertMessageParams{RoomID: params.RoomID, Seq: seq, SenderID: params.SenderID, ClientMsgID: params.ClientMsgID, Body: params.Text})
	if err != nil {
		var pgerr *pgconn.PgError
		if errors.As(err, &pgerr) && pgerr.Code == pgerrcode.UniqueViolation && pgerr.ConstraintName == "messages_idempotency" {
			_ = tx.Rollback(ctx)

			orig, err := s.repo.FindMessageByClientMsgID(ctx, store.FindMessageByClientMsgIDParams{RoomID: params.RoomID, SenderID: params.SenderID, ClientMsgID: params.ClientMsgID})

			if err != nil {
				return SaveResult{}, fmt.Errorf("find duplicate: %w", err)
			}

			return SaveResult{
				Seq:         orig.Seq,
				CreatedAt:   orig.CreatedAt,
				IsDuplicate: true,
			}, nil
		}
		return SaveResult{}, fmt.Errorf("insert message: %w", err)
	}

	err = qtx.MarkOwnMessageRead(ctx, store.MarkOwnMessageReadParams{Seq: seq, RoomID: params.RoomID, SenderID: params.SenderID})
	if err != nil {
		return SaveResult{}, fmt.Errorf("mark own message read: %w", err)
	}

	err = tx.Commit(ctx)
	if err != nil {
		return SaveResult{}, fmt.Errorf("commit transaction: %w", err)
	}

	return SaveResult{
		Seq:         seq,
		CreatedAt:   createdAt,
		IsDuplicate: false,
	}, nil
}
