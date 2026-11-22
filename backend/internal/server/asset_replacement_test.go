package server

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"frame-space/backend/internal/persistence"
	"frame-space/backend/internal/storage"
)

type typedUploadAssets struct {
	stubAssets
	calls, saved int
}

func (s *typedUploadAssets) SaveNodeUpload(_ context.Context, r io.Reader, scope storage.Scope, kind storage.Kind) (storage.Asset, error) {
	s.calls++
	data, err := io.ReadAll(r)
	if err != nil {
		return storage.Asset{}, err
	}
	if kind != storage.Image || string(data) == "wrong-kind" {
		return storage.Asset{}, &storage.Error{Status: 415, Code: "INVALID_ASSET_KIND", Message: "素材类型不符"}
	}
	s.saved++
	key := fmt.Sprintf("image-%d", s.saved)
	return storage.Asset{Key: key, URL: "/api/assets/content?key=" + key, Scope: scope, Kind: kind, Source: storage.Upload, ContentType: "image/png", Bytes: int64(len(data))}, nil
}

// Exercises the existing upload route and real PostgreSQL while keeping the
// object store in memory. No model or external storage is contacted.
func TestReplacingUploadKeepsNodeReferencesAndLatestAsset(t *testing.T) {
	db := authDB(t)
	objects := &typedUploadAssets{}
	router := newHandlerTestRouter(nil, objects, db)
	ctx := context.Background()
	if err := db.CreateCanvas(ctx, assetCanvas, "素材替换", handlerUserID); err != nil {
		t.Fatal(err)
	}
	const targetID = "71717171-7171-4171-8171-717171717171"
	snapshot := persistence.Snapshot{Viewport: persistence.Viewport{Zoom: 1}, Nodes: []persistence.Node{
		{ID: assetNode, Data: persistence.NodeData{Kind: "image", Name: "原图.png", Origin: "upload"}},
		{ID: targetID, Data: persistence.NodeData{Kind: "image", Name: "生成节点", Origin: "generated", Prompt: "参考 @原图.png", ReferenceIDs: []string{assetNode}, PromptParts: []persistence.PromptPart{
			{Type: "text", Text: "参考 "}, {Type: "reference", NodeID: assetNode, Kind: "image", Name: "原图.png"},
		}}},
	}}
	if err := snapshot.Validate(); err != nil {
		t.Fatal(err)
	}
	if _, err := db.SaveCanvas(ctx, assetCanvas, 0, snapshot); err != nil {
		t.Fatal(err)
	}
	post := func(nodeID, content string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/assets?canvasId="+assetCanvas+"&nodeId="+nodeID, strings.NewReader(content))
		req.Header.Set("Content-Type", "application/octet-stream")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}
	if w := post(assetNode, "old-image"); w.Code != http.StatusCreated {
		t.Fatalf("initial upload: %d %s", w.Code, w.Body.String())
	}
	if w := post(assetNode, "wrong-kind"); w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("wrong kind: %d %s", w.Code, w.Body.String())
	}
	if w := post(targetID, "image"); w.Code != http.StatusBadRequest {
		t.Fatalf("generated node upload: %d %s", w.Code, w.Body.String())
	}
	if w := post(assetNode, "new-image"); w.Code != http.StatusCreated {
		t.Fatalf("replacement: %d %s", w.Code, w.Body.String())
	}
	if objects.calls != 3 || objects.saved != 2 || objects.uploaded != 0 {
		t.Fatalf("unexpected storage calls: typed=%d saved=%d fallback=%d", objects.calls, objects.saved, objects.uploaded)
	}
	canvas, err := db.Canvas(ctx, assetCanvas)
	if err != nil {
		t.Fatal(err)
	}
	if len(canvas.Assets) != 1 || canvas.Assets[0].Key != "image-2" || canvas.Assets[0].NodeID != assetNode {
		t.Fatalf("latest asset not restored: %+v", canvas.Assets)
	}
	target := canvas.Snapshot.Nodes[1].Data
	if len(target.ReferenceIDs) != 1 || target.ReferenceIDs[0] != assetNode || len(target.PromptParts) != 2 || target.PromptParts[1].NodeID != assetNode {
		t.Fatalf("replacement changed references: %+v", target)
	}
	var assetCount int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM assets WHERE canvas_id=$1 AND node_id=$2`, assetCanvas, assetNode).Scan(&assetCount); err != nil || assetCount != 2 {
		t.Fatalf("previous asset must remain available: count=%d, err=%v", assetCount, err)
	}
}
