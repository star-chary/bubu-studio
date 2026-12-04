package server

import (
	"context"
	"slices"
	"testing"

	"frame-space/backend/internal/identity"
	"frame-space/backend/internal/persistence"
	"frame-space/backend/internal/storage"
)

func TestMCPConfigurePromptMentions(t *testing.T) {
	f := setupMCP(t)
	ctx := context.Background()
	session := f.sdkClient(t, f.token(t))
	userID, canvasID := f.user.session.User.ID, identity.ID()
	a, b, clip, image, video := identity.ID(), identity.ID(), identity.ID(), identity.ID(), identity.ID()
	if err := f.db.CreateCanvas(ctx, canvasID, "引用测试", userID); err != nil {
		t.Fatal(err)
	}
	snapshot := persistence.Snapshot{Viewport: persistence.Viewport{Zoom: 1}, Nodes: []persistence.Node{
		{ID: a, Data: persistence.NodeData{Kind: "image", Name: "角色"}},
		{ID: b, Data: persistence.NodeData{Kind: "image", Name: "角色"}},
		{ID: clip, Data: persistence.NodeData{Kind: "video", Name: "动作"}},
		{ID: image, Data: persistence.NodeData{Kind: "image", Name: "合影"}},
		{ID: video, Data: persistence.NodeData{Kind: "video", Name: "影片", VideoMode: "reference", ReferenceIDs: []string{a, clip}}},
	}}
	version, err := f.db.SaveOwnedCanvas(ctx, canvasID, userID, 0, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{a, b} {
		asset := storage.Asset{Key: "fixture-" + id, Kind: storage.Image, Source: storage.Upload, ContentType: "image/png", Bytes: 123,
			Scope: storage.Scope{CanvasID: canvasID, NodeID: id}, Media: &storage.MediaMetadata{Width: 1024, Height: 1024}}
		if err := f.db.RecordAsset(ctx, asset); err != nil {
			t.Fatal(err)
		}
	}
	ref := func(id string) map[string]string { return map[string]string{"type": "reference", "nodeId": id} }
	text := func(s string) map[string]string { return map[string]string{"type": "text", "text": s} }
	args := func(id string, patch map[string]any) map[string]any {
		return map[string]any{"canvasId": canvasID, "nodeId": id, "expectedVersion": version, "patch": patch}
	}
	configure := func(id string, patch map[string]any) persistence.NodeData {
		t.Helper()
		out, _ := callMCPResult[configureCanvasNodeOutput](t, session, "configure_canvas_node", args(id, patch))
		if out.Version != version+1 {
			t.Fatalf("unexpected version: %d", out.Version)
		}
		version = out.Version
		return out.Node.Data
	}

	// Same names, reverse mention order, repeated mention and literal @ text.
	parts := []any{ref(b), text("牵着"), ref(a), text("，"), ref(b), text("看向 @镜头")}
	data := configure(image, map[string]any{"referenceIds": []string{a, b}, "promptParts": parts})
	if data.Prompt != "@角色牵着@角色，@角色看向 @镜头" || len(data.PromptParts) != 6 ||
		data.PromptParts[0] != (persistence.PromptPart{Type: "reference", NodeID: b, Name: "角色", Kind: "image"}) {
		t.Fatalf("wrong reconstructed draft: %+v", data)
	}
	for _, patch := range []map[string]any{
		{"referenceIds": []string{a}},
		{"promptParts": []any{ref(clip)}, "referenceIds": []string{clip}},
		{"promptParts": []any{ref(image)}, "referenceIds": []string{image}},
		{"promptParts": []any{map[string]string{"type": "reference", "nodeId": a, "kind": "video"}}},
	} {
		expectMCPFailure(t, session, "configure_canvas_node", args(image, patch), "素材标签")
	}
	expectMCPFailure(t, session, "configure_canvas_node", args(image, map[string]any{"promptParts": parts, "prompt": "冲突文本"}), "省略 prompt")
	expectMCPFailure(t, session, "configure_canvas_node", args(video, map[string]any{"promptParts": []any{ref(b)}}), "素材标签")
	// Existing references are reused and both image and video tags are resolved.
	mixed := configure(video, map[string]any{"promptParts": []any{ref(a), text("模仿"), ref(clip)}})
	if mixed.Prompt != "@角色模仿@动作" || !slices.Equal(mixed.ReferenceIDs, []string{a, clip}) || mixed.PromptParts[2].Kind != "video" {
		t.Fatalf("wrong video draft: %+v", mixed)
	}
	expectMCPFailure(t, session, "configure_canvas_node", args(video, map[string]any{"videoMode": "text"}), "素材标签")
	expectMCPFailure(t, session, "configure_canvas_node", args(video, map[string]any{"videoMode": "image", "firstFrameId": a}), "素材标签")
	configure(video, map[string]any{
		"model":     map[string]any{"provider": "apimart", "modelId": "seedance-2.5"},
		"videoMode": "image", "firstFrameId": a, "promptParts": []any{ref(a)}, "prompt": "@角色",
	})
	plain := configure(video, map[string]any{"prompt": "@角色"})
	if len(plain.PromptParts) != 0 || plain.Prompt != "@角色" {
		t.Fatal("plain text should remove old tags without parsing @")
	}
	saved, _ := callMCPResult[getCanvasOutput](t, session, "get_canvas", map[string]any{"canvasId": canvasID})
	if saved.Version != version || !slices.Equal(saved.Nodes[3].Data.PromptParts, data.PromptParts) {
		t.Fatal("tags did not survive canvas reload")
	}
	// No worker runs. Inspect the actual queued task in the isolated schema.
	quote, _ := callMCPResult[quoteGenerationOutput](t, session, "quote_generation", map[string]any{"canvasId": canvasID, "nodeId": image})
	taskID := identity.ID()
	callMCPResult[generationTaskOutput](t, session, "start_generation", map[string]any{
		"canvasId": canvasID, "nodeId": image, "taskId": taskID, "canvasVersion": version,
		"points": quote.Points, "priceVersion": quote.PriceVersion, "quoteHash": quote.QuoteHash,
	})
	task, err := f.db.Task(ctx, taskID)
	if err != nil || task.CompiledPrompt != "图片2牵着图片1，图片2看向 @镜头" {
		t.Fatalf("wrong compiled prompt %q: %v", task.CompiledPrompt, err)
	}
}
