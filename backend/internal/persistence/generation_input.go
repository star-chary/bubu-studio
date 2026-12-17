package persistence

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"frame-space/backend/internal/apimart"
	"frame-space/backend/internal/ark"
	"frame-space/backend/internal/storage"
)

type Reference struct {
	NodeID   string `json:"nodeId"`
	AssetKey string `json:"assetKey"`
	Kind     string `json:"kind"`
	Role     string `json:"role,omitempty"`
}

// PromptLimit returns zero when APIMart documents no hard character limit.
// Unknown models are rejected by the separate model and billing checks.
func PromptLimit(provider, kind, model string) int {
	if provider != ProviderAPIMart {
		return 2000 // Ark
	}
	if kind == "video" {
		m, _ := apimart.VideoDefinition(model)
		return m.MaxPromptCharacters
	}
	m, _ := apimart.ImageDefinition(model)
	return m.MaxPromptCharacters
}

func validateCompiledPrompt(input Input, kind, prompt string) (string, error) {
	prompt = strings.TrimSpace(prompt)
	limit := PromptLimit(input.Provider, kind, input.Model)
	if (kind == "image" && prompt == "") || (limit > 0 && utf8.RuneCountInString(prompt) > limit) {
		return "", ErrInvalid
	}
	return prompt, nil
}

// CompilePrompt replaces stable node identities only. User text is never parsed
// as a mention: a literal @name remains literal. Numbers follow attachment order.
func CompilePrompt(input Input, kind string, bindings []Reference) (string, error) {
	if len(input.PromptParts) == 0 {
		return validateCompiledPrompt(input, kind, input.Prompt)
	}
	n := Node{ID: input.NodeID, Data: NodeData{Kind: kind, Prompt: input.Prompt, PromptParts: input.PromptParts}}
	if !validPromptParts(n) {
		return "", ErrInvalid
	}
	labels := map[string]string{}
	kinds := map[string]string{}
	counts := map[string]int{}
	for _, r := range bindings {
		counts[r.Kind]++
		prefix := map[string]string{"image": "图片", "video": "视频", "audio": "音频"}[r.Kind]
		labels[r.NodeID] = fmt.Sprintf("%s%d", prefix, counts[r.Kind])
		if kind == "video" && input.Provider == ProviderAPIMart {
			labels[r.NodeID] = apimart.ReferenceLabel(input.Model, r.Kind, counts[r.Kind])
		}
		kinds[r.NodeID] = r.Kind
	}
	var out strings.Builder
	for _, p := range input.PromptParts {
		if p.Type == "text" {
			out.WriteString(p.Text)
			continue
		}
		if labels[p.NodeID] == "" || kinds[p.NodeID] != p.Kind {
			return "", ErrPromptReferences
		}
		out.WriteString(labels[p.NodeID])
	}
	return validateCompiledPrompt(input, kind, out.String())
}

func (s *Store) bindReferences(ctx context.Context, input Input, kind string) ([]Reference, error) {
	refs := append([]Reference{}, input.References...)
	if kind == "image" {
		if len(refs) > 0 {
			return nil, ErrInvalid
		}
		for _, key := range input.ReferenceKeys {
			refs = append(refs, Reference{AssetKey: key, Kind: "image"})
		}
	}
	if kind == "video" {
		spec, ok := videoSpec(input)
		if !ok || len(input.ReferenceKeys) > 0 || (input.Mode == "text" && len(refs) != 0) || (input.Mode == "reference" && (len(refs) == 0 || len(refs) > spec.MaxImages+spec.MaxVideos+spec.MaxAudios)) {
			return nil, ErrInvalid
		}
	}
	seenKeys := map[string]bool{}
	seenNodes := map[string]bool{}
	counts := map[string]int{}
	var referenceBytes, maxReferenceBytes, maxSingleReferenceBytes int64
	if kind == "image" && input.Provider == ProviderAPIMart {
		if model, ok := apimart.ImageDefinition(input.Model); ok {
			maxReferenceBytes = model.MaxReferenceBytes
			maxSingleReferenceBytes = model.MaxSingleReferenceBytes
		}
	}
	if kind == "video" && input.Provider == ProviderAPIMart {
		if model, ok := apimart.VideoDefinition(input.Model); ok {
			maxReferenceBytes = model.MaxReferenceBytes
		}
	}
	for i, r := range refs {
		var a storage.Asset
		if err := s.Pool.QueryRow(ctx, `SELECT metadata FROM assets WHERE key=$1 AND canvas_id=$2 AND node_id<>$3`, r.AssetKey, input.CanvasID, input.NodeID).Scan(&a); err != nil {
			return nil, mapError(err)
		}
		expected := map[string]storage.Kind{"image": storage.Image, "video": storage.Video, "audio": storage.Audio}[r.Kind]
		if expected == "" || a.Kind != expected || (kind == "video" && a.NodeID != r.NodeID) || seenKeys[r.AssetKey] || seenNodes[a.NodeID] {
			return nil, ErrInvalid
		}
		if maxSingleReferenceBytes > 0 && (a.Bytes <= 0 || a.Bytes > maxSingleReferenceBytes) {
			return nil, ErrNanoReferenceSize
		}
		if maxReferenceBytes > 0 {
			if a.Bytes <= 0 || a.Bytes > maxReferenceBytes-referenceBytes {
				if input.Model == "gemini-nano-banana-2.1-ext" {
					return nil, ErrNanoReferenceSize
				}
				return nil, ErrReferenceSize
			}
			referenceBytes += a.Bytes
		}
		source, err := s.Node(ctx, input.CanvasID, a.NodeID)
		if err != nil || source.Data.Kind != r.Kind {
			return nil, ErrInvalid
		}
		seenKeys[r.AssetKey] = true
		seenNodes[a.NodeID] = true
		counts[r.Kind]++
		refs[i].NodeID = a.NodeID
	}
	if kind == "video" {
		spec, _ := videoSpec(input)
		if counts["image"] > spec.MaxImages || counts["video"] > spec.MaxVideos || counts["audio"] > spec.MaxAudios || (input.Model != ark.VideoModel && counts["image"]+counts["video"] == 0 && input.Mode == "reference") {
			return nil, ErrInvalid
		}
		if model, ok := apimart.VideoDefinition(input.Model); input.Provider == ProviderAPIMart && ok && model.MotionControl && (counts["image"] != 1 || counts["video"] != 1) {
			return nil, ErrInvalid
		}
	}
	return refs, nil
}

func videoSpec(in Input) (ark.VideoModelSpec, bool) {
	if in.Provider == ProviderAPIMart {
		m, ok := apimart.VideoDefinition(in.Model)
		maxVideos, maxSeconds := 0, float64(30)
		if in.Mode == "reference" && m.MaxReferenceVideos > 0 {
			maxVideos, maxSeconds = m.MaxReferenceVideos, m.MaxReferenceVideoSeconds
		}
		return ark.VideoModelSpec{MaxDuration: m.MaxDuration(), MaxImages: m.ReferenceLimit(in.Mode), MaxVideos: maxVideos, MaxReferenceSeconds: maxSeconds}, ok && m.Supports(in.Mode)
	}
	if in.Provider != "" && in.Provider != "ark" {
		return ark.VideoModelSpec{}, false
	}
	return ark.VideoSpec(in.Model)
}

func normalizeVideoOptions(in *Input) error {
	if in.Provider == "ark" {
		in.Provider = "" // Preserve equality with saved legacy task inputs.
	}
	if in.Model == "" {
		in.Model = ark.VideoModel
	}
	if in.Mode == "" {
		in.Mode = "reference"
	}
	if in.Resolution == "" {
		in.Resolution = "480p"
	}
	if in.Ratio == "" {
		in.Ratio = "16:9"
	}
	if in.Provider == ProviderAPIMart {
		r := ark.VideoRequest{Model: in.Model, Mode: in.Mode, Prompt: in.Prompt, Parameters: in.Parameters, Resolution: in.Resolution, Ratio: in.Ratio, Duration: in.Duration, GenerateAudio: in.GenerateAudio == nil || *in.GenerateAudio}
		if !apimart.NormalizeVideoRequest(&r) {
			return ErrInvalid
		}
		if in.Parameters != nil {
			in.Parameters = r.Parameters
		}
		in.Resolution, in.Ratio, in.Duration = r.Resolution, r.Ratio, r.Duration
		in.GenerateAudio = &r.GenerateAudio
		return nil
	}
	if in.Parameters != nil {
		return ErrInvalid
	}
	// The HTTP boundary supplies defaults only for omitted numeric/bool fields.
	spec, ok := videoSpec(*in)
	if !ok || (in.Mode != "reference" && in.Mode != "text") || (in.Resolution != "480p" && in.Resolution != "720p") || in.Duration < 4 || in.Duration > spec.MaxDuration {
		return ErrInvalid
	}
	switch in.Ratio {
	case "16:9", "4:3", "1:1", "3:4", "9:16", "21:9", "adaptive":
	default:
		return ErrInvalid
	}
	return nil
}

func NormalizeVideoInput(in *Input) error {
	if in.ImageOptions != nil {
		return ErrInvalid
	}
	if normalizeVideoOptions(in) != nil {
		return ErrInvalid
	}
	if in.Mode == "text" {
		if len(in.References) != 0 || len(in.ReferenceKeys) != 0 || strings.TrimSpace(in.Prompt) == "" {
			return ErrInvalid
		}
		for _, part := range in.PromptParts {
			if part.Type != "text" {
				return ErrInvalid
			}
		}
	} else if len(in.References) == 0 || len(in.References) > 50 || len(in.ReferenceKeys) != 0 {
		return ErrInvalid
	}
	if in.Mode == "image" && (in.Provider != ProviderAPIMart || len(in.References) != 1 || in.References[0].Kind != "image" || in.References[0].Role != "first_frame") {
		return ErrInvalid
	}
	for _, ref := range in.References {
		if in.Mode != "image" && ref.Role != "" {
			return ErrInvalid
		}
	}
	if len(in.PromptParts) == 0 {
		prompt, err := validateCompiledPrompt(*in, "video", in.Prompt)
		if err != nil {
			return err
		}
		in.Prompt = prompt
	}
	if !ValidID(in.CanvasID) || !ValidID(in.NodeID) {
		return ErrInvalid
	}
	return nil
}
