package apimart

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestOptimizePromptUsesOneChatCompletion(t *testing.T) {
	const original = "Warm light on [[BUBU_REF_IMAGE_1]]."
	const optimized = "A warm wash of light falls across [[BUBU_REF_IMAGE_1]]."
	var submits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		submits.Add(1)
		if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer test-key" {
			t.Error("optimization must use the APIMart chat endpoint")
		}
		var input struct {
			Model          string            `json:"model"`
			Messages       []chatMessage     `json:"messages"`
			Stream         *bool             `json:"stream"`
			EnableThinking *bool             `json:"enable_thinking"`
			ResponseFormat map[string]string `json:"response_format"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if input.Model != "qwen3.8-flash" || input.Stream == nil || *input.Stream || input.EnableThinking == nil || *input.EnableThinking || input.ResponseFormat["type"] != "json_object" {
			t.Error("expected a non-streaming Qwen3.8 Flash request with JSON output and thinking disabled")
		}
		if len(input.Messages) != 2 || input.Messages[0] != (chatMessage{Role: "system", Content: "rewrite rules"}) || input.Messages[1] != (chatMessage{Role: "user", Content: original}) {
			t.Error("expected separate rules and user prompt messages")
		}
		content, _ := json.Marshal(map[string]string{"prompt": optimized})
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []map[string]any{{
			"message": chatMessage{Role: "assistant", Content: string(content)}, "finish_reason": "stop",
		}}})
	}))
	defer upstream.Close()
	client, err := NewClient("test-key", "")
	if err != nil {
		t.Fatal(err)
	}
	client.baseURL = upstream.URL + "/v1"
	result, err := client.OptimizePrompt(context.Background(), "rewrite rules", original)
	if err != nil || result != optimized || submits.Load() != 1 {
		t.Fatalf("got prompt %q, error %v, calls %d", result, err, submits.Load())
	}
}
