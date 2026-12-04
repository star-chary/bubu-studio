package persistence

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"frame-space/backend/internal/storage"
	"github.com/jackc/pgx/v5"
)

var ErrCanvasUploadCommitUnknown = errors.New("canvas upload commit outcome unknown")

type CanvasUpload struct {
	storage.Scope
	Name string
	Kind string
}

func (u CanvasUpload) valid(userID string) bool {
	return ValidID(userID) && storage.ValidateScope(u.Scope) == nil &&
		(u.Kind == "image" || u.Kind == "video" || u.Kind == "audio") &&
		strings.TrimSpace(u.Name) != "" && u.Name != "." && u.Name != ".." && utf8.RuneCountInString(u.Name) <= 255 &&
		!strings.ContainsAny(u.Name, "/\\") && strings.IndexFunc(u.Name, unicode.IsControl) < 0
}

const ownedUploadCanvasSQL = `SELECT snapshot FROM canvases WHERE id=$1 AND owner_user_id=$2
	AND EXISTS (SELECT 1 FROM users WHERE id=$2 AND status='active')`

func canvasUploadPayload(raw []byte, upload CanvasUpload) ([]byte, Position, error) {
	var snapshot Snapshot
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		return nil, Position{}, err
	}
	if slices.ContainsFunc(snapshot.Nodes, func(n Node) bool { return n.ID == upload.NodeID }) {
		return nil, Position{}, ErrConflict
	}
	point := defaultCanvasNodePosition(snapshot.Nodes)
	payload, err := appendCanvasNode(raw, snapshot, Node{
		ID: upload.NodeID, Position: point, Data: NodeData{Kind: upload.Kind, Name: upload.Name, Origin: "upload"},
	})
	return payload, point, err
}

func (s *Store) CheckCanvasUploadTarget(ctx context.Context, userID string, upload CanvasUpload) error {
	if !upload.valid(userID) {
		return ErrInvalid
	}
	var raw []byte
	if err := s.Pool.QueryRow(ctx, ownedUploadCanvasSQL, upload.CanvasID, userID).Scan(&raw); err != nil {
		return mapError(err)
	}
	_, _, err := canvasUploadPayload(raw, upload)
	return err
}

// The node and asset become visible together. The snapshot lock is held only
// for database work, after the file has finished uploading to object storage.
func (s *Store) SaveOwnedCanvasUpload(ctx context.Context, userID string, upload CanvasUpload, asset storage.Asset) (CanvasNodeCreation, error) {
	var result CanvasNodeCreation
	if !upload.valid(userID) || asset.Scope != upload.Scope || asset.Key == "" || asset.Bytes <= 0 ||
		asset.Source != storage.Upload || string(asset.Kind) != upload.Kind+"s" {
		return result, ErrInvalid
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(context.Background())
	var raw []byte
	if err = tx.QueryRow(ctx, ownedUploadCanvasSQL+" FOR UPDATE", upload.CanvasID, userID).Scan(&raw); err != nil {
		return result, mapError(err)
	}
	payload, position, err := canvasUploadPayload(raw, upload)
	if err != nil {
		return result, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO assets(key,canvas_id,node_id,metadata) VALUES($1,$2,$3,$4)`, asset.Key, asset.CanvasID, asset.NodeID, asset); err != nil {
		return result, err
	}
	var version int64
	if err = tx.QueryRow(ctx, `UPDATE canvases SET snapshot=$3,version=version+1,updated_at=now()
		WHERE id=$1 AND owner_user_id=$2 RETURNING version`, upload.CanvasID, userID, payload).Scan(&version); err != nil {
		return result, mapError(err)
	}
	if err = tx.Commit(ctx); err != nil {
		if errors.Is(err, pgx.ErrTxCommitRollback) {
			return result, err
		}
		return result, fmt.Errorf("%w: %w", ErrCanvasUploadCommitUnknown, err)
	}
	return CanvasNodeCreation{upload.CanvasID, upload.NodeID, upload.Kind, upload.Name, position, version, true}, nil
}
