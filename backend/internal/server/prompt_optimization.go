package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"frame-space/backend/internal/ark"
	"github.com/gin-gonic/gin"
)

// The rules adapt shinpr/mcp-image's image-generation skill and sd25-pe to
// Bubu's text-only request: the editor owns the actual reference bindings.
const sharedPromptOptimizationRules = `你负责改写用户已经输入的媒体生成提示词。完整保留用户指定的主体、数量、关系、动作、结果、颜色、材质、风格和限制。
跟随原提示词的主要描述语言。中英混写时保留专有名词、画面中指定的文字与对白原文。用户明确指定输出语言时遵循该要求。
形如 [[BUBU_REF_IMAGE_1]] 的占位符代表已有素材引用。按原顺序逐字复制每一个占位符，包括重复引用的各次出现。保留每项素材原来的主体、用途和采用范围。例如原文只参考某张图的杯形，改写也只引用杯形，颜色和材质仍按原文描述。措辞保留原文的参考强度。没有提供素材内容时，仅依据原文，勿臆测素材细节或新增引用。
用具体、可见的描述澄清原意，按需求补充构图、光影或镜头表达。保持简洁，避免添加通用画质词或未要求的限制。
只返回一个 JSON 对象 {"prompt":"优化后的提示词正文"}。正文使用可直接提交的提示词，省去解释、代码围栏、模板占位文字与替代版本。`

const imagePromptOptimizationRules = `图片：先明确画面用途与主体，再按需要写清场景、构图、空间比例、光线、颜色和材质。保留用户指定的画面风格和准确文案。
多图合成时写清各图对应的主体或特点，以及它们在画面中的空间、光影关系。改图时明确修改区域、目标效果和保留内容。海报和图文设计清楚描述文字位置、视觉层级和留白。`

const videoPromptOptimizationRules = `视频：先锁定主体及数量、关键道具、场景、空间关系、事件因果和结束状态。将抽象情绪转为可观察的动作和表情，说明镜头围绕谁、如何开始、如何移动和收束。短简单场景用简洁叙述，复杂场景按事件阶段组织。
按原文分别交代图片、视频、音频的用途，保持身份、动作、台词、音色和说话人对应。保留用户给出的镜头编号、指定首尾帧及事件时间段。通过画布设置的画幅、总时长、分辨率和声音开关属于生成参数。
有明确编辑意图时说明原视频、修改对象和继承的内容，声音编辑写明说话人或声音范围。有明确延长意图时保留方向和边界帧的连续性。只有用户明确描述的模式、声音、对白和效果才写入提示词。`

type promptOptimizer interface {
	OptimizePrompt(ctx context.Context, instructions, prompt string) (string, error)
}

func promptOptimizationHandler(optimizer promptOptimizer) gin.HandlerFunc {
	limiter := &authLimiter{entries: map[string]attemptBucket{}}
	return func(c *gin.Context) {
		if optimizer == nil {
			authFailure(c, http.StatusServiceUnavailable, "MODEL_NOT_CONFIGURED", "提示词优化服务尚未配置。")
			return
		}
		var input struct {
			Kind          string `json:"kind"`
			Prompt        string `json:"prompt"`
			MaxCharacters int    `json:"maxCharacters"`
		}
		if !decodeJSON(c, &input, 128<<10) {
			return
		}
		input.Prompt = strings.TrimSpace(input.Prompt)
		if input.Prompt == "" || utf8.RuneCountInString(input.Prompt) > 32000 || input.MaxCharacters < 0 || input.MaxCharacters > 32000 {
			authFailure(c, http.StatusBadRequest, "INVALID_PROMPT_OPTIMIZATION", "提示词为空或超出可优化的长度。")
			return
		}
		var rules string
		switch input.Kind {
		case "image":
			rules = imagePromptOptimizationRules
		case "video":
			rules = videoPromptOptimizationRules
		default:
			authFailure(c, http.StatusBadRequest, "INVALID_PROMPT_OPTIMIZATION", "请选择图片或视频节点。")
			return
		}
		if !limiter.allow(c.GetString("userID"), 60) {
			authFailure(c, http.StatusTooManyRequests, "PROMPT_OPTIMIZATION_RATE_LIMITED", "提示词优化过于频繁，请稍后再试。")
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 35*time.Second)
		defer cancel()
		instructions := sharedPromptOptimizationRules + "\n\n" + rules
		if input.MaxCharacters > 0 {
			instructions += fmt.Sprintf("\n\n提示词尽量控制在 %d 个字符以内，引用占位符视为图片、视频或音频标签。", input.MaxCharacters)
		}
		result, err := optimizer.OptimizePrompt(ctx, instructions, input.Prompt)
		if err != nil {
			var providerError *ark.APIError
			switch {
			case errors.Is(err, context.DeadlineExceeded):
				authFailure(c, http.StatusGatewayTimeout, "PROMPT_OPTIMIZATION_TIMEOUT", "提示词优化超时，请重试。")
			case errors.As(err, &providerError):
				authFailure(c, providerError.Status, providerError.Code, providerError.Message)
			default:
				authFailure(c, http.StatusBadGateway, "PROMPT_OPTIMIZATION_FAILED", "提示词优化失败，请重试。")
			}
			return
		}
		c.JSON(http.StatusOK, gin.H{"prompt": result})
	}
}
