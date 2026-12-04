package server

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"frame-space/backend/internal/identity"
	"frame-space/backend/internal/persistence"
	"frame-space/backend/internal/storage"
)

type mcpUploadTestStore struct {
	mcpTestAssets
	want            map[storage.Kind][]byte
	uploads         int
	discarded       int
	beforeReturning func()
}

func (s *mcpUploadTestStore) SaveNodeUpload(_ context.Context, r io.Reader, scope storage.Scope, kind storage.Kind) (storage.Asset, error) {
	b, err := io.ReadAll(r)
	if err != nil {
		return storage.Asset{}, &storage.Error{Status: 413, Code: "FILE_TOO_LARGE"}
	}
	if !bytes.Equal(b, s.want[kind]) {
		return storage.Asset{}, &storage.Error{Status: 415, Code: "INVALID_ASSET_KIND", Message: "素材内容与声明类型不符"}
	}
	s.uploads++
	if s.beforeReturning != nil {
		s.beforeReturning()
	}
	return storage.Asset{
		Key: "private-upload-" + identity.ID(), URL: "https://private.example.test/file",
		Kind: kind, Source: storage.Upload, Bytes: int64(len(b)), ContentType: http.DetectContentType(b), Scope: scope,
	}, nil
}

func (s *mcpUploadTestStore) DiscardCanvasUpload(_ context.Context, _ storage.Asset) error {
	s.discarded++
	return nil
}

func TestMCPUploadLocalAsset(t *testing.T) {
	file, err := os.ReadFile("../../../frontend/tests/fixtures/sample-image.png")
	if err != nil {
		t.Fatal(err)
	}
	objects := &mcpUploadTestStore{want: map[storage.Kind][]byte{storage.Image: file}}
	f := setupMCPWithAssets(t, objects)
	ctx := context.Background()
	canvasID, otherCanvasID := identity.ID(), identity.ID()
	userID := f.user.session.User.ID
	if err := f.db.CreateCanvas(ctx, canvasID, "本地测试素材", userID); err != nil {
		t.Fatal(err)
	}
	other := signIn(t, f.h, "mcp-upload-other@example.test", "test password")
	if err := f.db.CreateCanvas(ctx, otherCanvasID, "他人画布", other.session.User.ID); err != nil {
		t.Fatal(err)
	}
	accessToken := f.token(t)
	session := f.sdkClient(t, accessToken)
	params := func(canvas, node, name string) map[string]any {
		args := map[string]any{"canvasId": canvas, "fileName": name, "kind": "image"}
		if node != "" {
			args["nodeId"] = node
		}
		return args
	}
	expectMCPFailure(t, session, "upload_canvas_asset", params(otherCanvasID, "", "ref.png"), "不属于当前用户")
	expectMCPFailure(t, session, "upload_canvas_asset", params(canvasID, "", "../ref.png"), "文件名无效")
	prepare := func(node string) uploadCanvasAssetOutput {
		t.Helper()
		ticket, _ := callMCPResult[uploadCanvasAssetOutput](t, session, "upload_canvas_asset", params(canvasID, node, "参考图.png"))
		if ticket.CanvasID != canvasID || !persistence.ValidID(ticket.NodeID) || ticket.Method != "POST" ||
			ticket.UploadURL != f.url+mcpUploadPath || ticket.MaxBytes != storage.MaxImageBytes ||
			!ticket.ExpiresAt.After(time.Now()) || ticket.Headers["Authorization"] == "Bearer "+accessToken {
			t.Fatal("unexpected upload capability")
		}
		return ticket
	}
	post := func(ticket uploadCanvasAssetOutput, content []byte, contentLength int64) *httptest.ResponseRecorder {
		t.Helper()
		// Query parameters cannot redirect the upload to a different canvas.
		r := httptest.NewRequest(ticket.Method, ticket.UploadURL+"?canvasId="+otherCanvasID, bytes.NewReader(content))
		r.ContentLength = contentLength
		for name, value := range ticket.Headers {
			r.Header.Set(name, value)
		}
		w := httptest.NewRecorder()
		f.h.ServeHTTP(w, r)
		return w
	}
	ticket := prepare("")
	initial, _ := callMCPResult[getCanvasOutput](t, session, "get_canvas", map[string]any{"canvasId": canvasID})
	if initial.NodeCount != 0 || initial.Version != 0 {
		t.Fatal("issuing a ticket modified the canvas")
	}
	assertStatus(t, f.request(http.MethodPost, mcpUploadPath, nil, nil, map[string]string{
		"Authorization": "Bearer " + accessToken, "Content-Type": "application/octet-stream",
	}), 401)
	assertStatus(t, f.request(http.MethodPost, "/mcp", nil, nil, map[string]string{
		"Authorization": ticket.Headers["Authorization"],
	}), 401)
	tooLarge := prepare("")
	assertStatus(t, post(tooLarge, file, storage.MaxImageBytes+1), 413)
	bad := prepare("")
	assertStatus(t, post(bad, []byte("not an image"), -1), 415)
	w := post(ticket, file, int64(len(file)))
	assertStatus(t, w, 201)
	if strings.Contains(w.Body.String(), "private-upload") || strings.Contains(w.Body.String(), "private.example.test") {
		t.Fatal("upload response exposed private storage details")
	}
	assertStatus(t, post(ticket, file, int64(len(file))), 401)
	expectMCPFailure(t, session, "upload_canvas_asset", params(canvasID, ticket.NodeID, "ref.png"), "已存在")
	got, _ := callMCPResult[getCanvasOutput](t, session, "get_canvas", map[string]any{"canvasId": canvasID})
	node := got.Nodes[0]
	if got.NodeCount != 1 || got.Version != 1 || node.ID != ticket.NodeID || node.Data.Name != "参考图.png" ||
		node.Data.Origin != "upload" || node.Asset == nil || node.Asset.Bytes != int64(len(file)) {
		t.Fatalf("upload not restored in canvas: %+v", got)
	}
	for _, fixture := range []struct {
		file string
		kind string
	}{
		{"reference-video.mp4", "video"},
		{"reference-audio.wav", "audio"},
	} {
		body, err := os.ReadFile("../../../frontend/tests/fixtures/" + fixture.file)
		if err != nil {
			t.Fatal(err)
		}
		limit := mcpUploadLimits[fixture.kind]
		objects.want[limit.kind] = body
		target, _ := callMCPResult[uploadCanvasAssetOutput](t, session, "upload_canvas_asset", map[string]any{
			"canvasId": canvasID, "kind": fixture.kind, "fileName": fixture.file,
		})
		if target.MaxBytes != limit.size {
			t.Fatal("unexpected size limit")
		}
		assertStatus(t, post(target, body, int64(len(body))), 201)
		saved, err := f.db.Node(ctx, canvasID, target.NodeID)
		if err != nil || saved.Data.Kind != fixture.kind || saved.Data.Origin != "upload" {
			t.Fatalf("wrong uploaded node for %s: %+v %v", fixture.kind, saved, err)
		}
	}
	// Revoke while bytes are being transferred. The object must be discarded
	// and the transaction must not add a visible node.
	toRevoke := prepare("")
	objects.beforeReturning = func() {
		store := persistence.OAuthStore{DB: f.db}
		if err := store.RemoveByAccess(ctx, accessToken); err != nil {
			t.Fatal(err)
		}
	}
	assertStatus(t, post(toRevoke, file, int64(len(file))), 401)
	saved, err := f.db.Canvas(ctx, canvasID)
	if err != nil || objects.uploads != 4 || objects.discarded != 1 || len(saved.Snapshot.Nodes) != 3 || len(saved.Assets) != 3 {
		t.Fatalf("unexpected final upload state: uploaded=%d discarded=%d err=%v", objects.uploads, objects.discarded, err)
	}
}
