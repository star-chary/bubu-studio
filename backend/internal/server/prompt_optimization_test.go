package server

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

type promptOptimizerFunc func(context.Context, string, string) (string, error)

func (optimize promptOptimizerFunc) OptimizePrompt(ctx context.Context, instructions, prompt string) (string, error) {
	return optimize(ctx, instructions, prompt)
}

func TestPromptOptimizationChoosesMediaRules(t *testing.T) {
	for _, kind := range []string{"image", "video"} {
		t.Run(kind, func(t *testing.T) {
			const prompt = "Put the cup from [[BUBU_REF_IMAGE_1]] by the window."
			expected := imagePromptOptimizationRules
			if kind == "video" {
				expected = videoPromptOptimizationRules
			}
			optimizer := promptOptimizerFunc(func(ctx context.Context, instructions, original string) (string, error) {
				if _, ok := ctx.Deadline(); !ok || original != prompt ||
					!strings.Contains(instructions, expected) ||
					!strings.Contains(instructions, "跟随原提示词的主要描述语言") ||
					!strings.Contains(instructions, "按原顺序逐字复制每一个占位符") ||
					!strings.Contains(instructions, "1800 个字符") {
					t.Error("optimization did not get the selected rules, language, references and length budget")
				}
				return "Set the cup from [[BUBU_REF_IMAGE_1]] next to the window.", nil
			})
			router := gin.New()
			router.POST("/api/prompts/optimize", func(c *gin.Context) { c.Set("userID", "test-user") }, promptOptimizationHandler(optimizer))
			response := authRequest(router, nil, http.MethodPost, "/api/prompts/optimize",
				map[string]any{"kind": kind, "prompt": prompt, "maxCharacters": 1800}, nil)
			if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "Set the cup from") {
				t.Fatalf("got status %d and body %s", response.Code, response.Body.String())
			}
		})
	}
}
