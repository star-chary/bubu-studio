package apimart

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"frame-space/backend/internal/ark"
)

const promptOptimizationModel = "qwen3.8-flash"

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

func (c *Client) OptimizePrompt(ctx context.Context, instructions, prompt string) (string, error) {
	if c == nil || c.apiKey == "" {
		return "", &ark.APIError{Status: http.StatusServiceUnavailable, Code: "MODEL_NOT_CONFIGURED", Message: "提示词优化服务尚未配置。"}
	}

	payload := struct {
		Model          string            `json:"model"`
		Messages       []chatMessage     `json:"messages"`
		Stream         bool              `json:"stream"`
		EnableThinking bool              `json:"enable_thinking"`
		MaxTokens      int               `json:"max_tokens"`
		ResponseFormat map[string]string `json:"response_format"`
	}{
		Model: promptOptimizationModel,
		Messages: []chatMessage{
			{Role: "system", Content: instructions},
			{Role: "user", Content: prompt},
		},
		Stream:         false,
		EnableThinking: false,
		MaxTokens:      4096,
		ResponseFormat: map[string]string{"type": "json_object"},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	// Text completions are billed per request. Reuse the single-submit transport.
	req.GetBody = nil
	resp, err := c.submitHTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusTooManyRequests {
		return "", &ark.APIError{Status: http.StatusTooManyRequests, Code: "PROMPT_OPTIMIZATION_RATE_LIMITED", Message: "提示词优化请求较多，请稍后再试。"}
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("APIMart chat completion returned HTTP %d", resp.StatusCode)
	}

	var completion struct {
		Choices []struct {
			Message      chatMessage `json:"message"`
			FinishReason string      `json:"finish_reason"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&completion); err != nil {
		return "", fmt.Errorf("invalid APIMart chat completion")
	}
	if len(completion.Choices) != 1 || completion.Choices[0].FinishReason != "stop" {
		return "", fmt.Errorf("incomplete APIMart chat completion")
	}
	var result struct {
		Prompt string `json:"prompt"`
	}
	if err := json.Unmarshal([]byte(completion.Choices[0].Message.Content), &result); err != nil {
		return "", fmt.Errorf("invalid APIMart prompt optimization result")
	}
	optimized := strings.TrimSpace(result.Prompt)
	if optimized == "" {
		return "", fmt.Errorf("empty APIMart prompt optimization result")
	}
	return optimized, nil
}
