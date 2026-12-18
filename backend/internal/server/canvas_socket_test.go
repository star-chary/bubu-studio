package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"frame-space/backend/internal/identity"
	"github.com/gorilla/websocket"
)

func TestCanvasSaveSocket(t *testing.T) {
	db := authDB(t)
	t.Setenv("APP_ORIGINS", "http://127.0.0.1:5173")
	h := NewRouter(nil, &stubAssets{}, db)
	server := httptest.NewServer(h)
	defer server.Close()
	client := signIn(t, h, "canvas-socket@example.test", "canvas-test")
	id := identity.ID()
	assertStatus(t, authRequest(h, client, "POST", "/api/canvases", map[string]string{"id": id}, nil), 201)
	url := "ws" + strings.TrimPrefix(server.URL, "http") + "/api/canvases/" + id + "/ws"
	header := http.Header{"Cookie": {client.cookie.Name + "=" + client.cookie.Value}, "Origin": {"http://127.0.0.1:5173"}}
	otherOrigin := header.Clone()
	otherOrigin.Set("Origin", "https://unlisted.example")
	if conn, resp, err := websocket.DefaultDialer.Dial(url, otherOrigin); err == nil {
		conn.Close()
		t.Fatal("unlisted origin connected")
	} else if resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatal("expected forbidden handshake", err)
	}
	dial := func() *websocket.Conn {
		conn, _, err := websocket.DefaultDialer.Dial(url, header)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		conn.SetReadDeadline(time.Now().Add(10 * time.Second))
		return conn
	}
	groupID := identity.ID()
	packet := map[string]any{
		"type": "save", "requestId": identity.ID(), "csrfToken": client.session.CSRFToken,
		"payload": map[string]any{"version": 0, "snapshot": map[string]any{
			"formatVersion": 2,
			"groups":        []any{map[string]any{"id": groupID, "name": "分镜", "color": "gray"}},
			"nodes":         []any{map[string]any{"id": identity.ID(), "groupId": groupID, "data": map[string]any{"kind": "image", "name": "草稿"}}},
			"viewport":      map[string]any{"x": 7, "y": 1, "zoom": 1},
		}},
	}
	// Drop the first connection without consuming its receipt, then replay.
	first := dial()
	if err := first.WriteJSON(packet); err != nil {
		t.Fatal(err)
	}
	first.Close()
	conn := dial()
	check := func(wantType, wantCode string) {
		t.Helper()
		if err := conn.WriteJSON(packet); err != nil {
			t.Fatal(err)
		}
		var reply struct {
			Type, Code, RequestID string
			Version               int
		}
		if err := conn.ReadJSON(&reply); err != nil {
			t.Fatal(err)
		}
		if reply.Type != wantType || reply.Code != wantCode || reply.RequestID != packet["requestId"] ||
			(wantType == "saved" && reply.Version != 1) {
			t.Fatalf("unexpected reply %+v", reply)
		}
	}
	check("saved", "")
	check("saved", "")
	stored, err := db.Canvas(context.Background(), id)
	if err != nil || stored.Version != 1 || stored.Snapshot.Viewport.X != 7 {
		t.Fatal("snapshot did not round-trip", err)
	}
	if len(stored.Snapshot.Groups) != 1 || stored.Snapshot.Groups[0].ID != groupID || len(stored.Snapshot.Nodes) != 1 || stored.Snapshot.Nodes[0].GroupID != groupID {
		t.Fatal("socket save dropped group membership")
	}
	packet["payload"] = map[string]any{"version": 0, "snapshot": map[string]any{
		"nodes": []any{}, "viewport": map[string]any{"x": 8, "y": 1, "zoom": 1},
	}}
	check("error", "VERSION_CONFLICT")
	packet["csrfToken"] = ""
	check("error", "CSRF_INVALID")
	conn = dial()
	assertStatus(t, authRequest(h, client, "POST", "/api/auth/logout", nil, nil), 204)
	check("error", "AUTH_REQUIRED")
}
