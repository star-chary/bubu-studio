package apimart

import (
	"fmt"
	"testing"

	"frame-space/backend/internal/ark"
)

func TestRetiredModelsCannotBeQuoted(t *testing.T) {
	for kind, ids := range map[string][]string{
		"image": {"flux-3-image", "flux-3-image-klein", "qwen-image-3.0-pro"},
		"video": {"kling-v2-6-motion-control",
			"kling-v3-motion-control",
			"kling-3.0-turbo",
			"kling-v3",
			"kling-v3-omni",
			"happyhorse-1.1",
			"happyhorse-1.0",
			"viduq4-preview",
			"viduq3-pro",
			"grok-imagine-video-1.5",
			"pixverse-v6",
			"veo3.1-quality-official",
			"veo3.1-fast-official",
			"skyreels-v4-std"},
	} {
		for _, id := range ids {
			if Billable(kind, id) {
				t.Errorf("retired %s model %s still billable", kind, id)
			}
		}
	}
	if !Billable("video", "flux-3-video") || !Billable("video", "kling-v4") || !Billable("video", "kling-v4.5-preview") {
		t.Fatal("retained video models must stay billable")
	}
}

func TestFixedCreditsPricingExamples(t *testing.T) {
	for _, tc := range []struct {
		kind, model, resolution string
		duration                int
		audio                   bool
		references              int
		points                  int64
	}{
		{"image", "seedream-5-0-lite", "2K", 0, false, 0, 6},
		{"image", "muse-image-ext", "", 0, false, 0, 2},
		{"image", "muse-image-ext", "", 0, false, 9, 2},
		{"image", "seedream-5-5", "1K", 0, false, 0, 4},
		{"image", "seedream-5-5", "1.5K", 0, false, 2, 6},
		{"image", "seedream-5-5", "2K", 0, false, 0, 4},
		{"image", "seedream-5-5", "2K", 0, false, 1, 6},
		{"image", "seedream-5-5", "2K", 0, false, 10, 14},
		{"image", "gemini-nano-banana-2.1-ext", "1K", 0, false, 0, 4},
		{"image", "gemini-nano-banana-2.1-ext", "4K", 0, false, 14, 4},
		{"image", "gemini-nano-banana-2.1", "1K", 0, false, 0, 6},
		{"image", "gemini-nano-banana-2.1", "2K", 0, false, 0, 8},
		{"image", "gemini-nano-banana-2.1", "4K", 0, false, 0, 16},
		{"image", "seedream-5-0-pro", "2K", 0, false, 1, 12},
		{"image", "seedream-5-0-pro", "2K", 0, false, 10, 14},
		{"video", "kling-v4.5-preview", "480p", 3, true, 0, 28},
		{"video", "kling-v4.5-preview", "480p", 45, true, 1, 412},
		{"video", "kling-v4.5-preview", "1080p", 5, true, 1, 172},
		{"video", "kling-v4.5-preview", "1080p", 45, true, 0, 1544},
		{"video", "muse-video-ext", "720p", 10, true, 0, 22},
		{"video", "muse-video-2-ext", "720p", 10, true, 10, 22},
		{"video", "muse-video-2-ext", "720p", 4, true, 1, 10},
		{"video", "muse-video-2-ext", "720p", 30, true, 0, 64},
		{"video", "MiniMax-H3", "768P", 5, false, 5, 50},
		{"video", "MiniMax-H3", "768P", 5, false, 6, 54},
		{"video", "wan3.0-video", "720P", 5, false, 0, 58},
		{"video", "seedance-2.5", "480p", 20, false, 0, 334},
		{"video", "seedance-2.5", "720p", 5, false, 0, 188},
		{"video", "seedance-2.5", "1080p", 5, true, 0, 462},
	} {
		t.Run(fmt.Sprintf("%s/%s/%s/%d/%t/%d", tc.kind, tc.model, tc.resolution, tc.duration, tc.audio, tc.references), func(t *testing.T) {
			points, ok := FixedCredits(tc.kind, tc.model, tc.resolution, tc.duration, tc.audio, tc.references)
			if !ok || points != tc.points {
				t.Fatalf("got %d, %v; want %d", points, ok, tc.points)
			}
		})
	}
	for _, tc := range []struct {
		kind, model, resolution string
		duration                int
	}{
		{"video", "seedance-2.5", "4k", 5},
		{"image", "midjourney", "1K", 0},
		{"image", "muse-image-ext", "1K", 0},
		{"video", "wan3.0-video", "720P", -1},
		{"video", "kling-v4.5-preview", "720p", 5},
		{"video", "kling-v4.5-preview", "480p", 46},
		{"video", "kling-v4", "720p", 31},
	} {
		if _, ok := FixedCredits(tc.kind, tc.model, tc.resolution, tc.duration, false, 0); ok {
			t.Fatalf("accepted unpriced request: %+v", tc)
		}
	}
}

// Every priced model must have an execution contract, and every exposed
// resolution must have a price for both audio states.
func TestBillingTableCoversExecutionResolutions(t *testing.T) {
	if BillingVersion() == "" {
		t.Fatal("missing pricing version")
	}
	for id := range billing.Images {
		definition, ok := ImageDefinition(id)
		if !ok {
			t.Fatalf("image %s has no execution contract", id)
		}
		for _, field := range definition.Parameters {
			if field.Key == "resolution" {
				for _, raw := range field.Enum {
					if _, ok := FixedCredits("image", id, raw.(string), 0, false, 0); !ok {
						t.Errorf("image %s %v is not priced", id, raw)
					}
				}
			}
		}
	}
	for id := range billing.Videos {
		definition, ok := VideoDefinition(id)
		if !ok {
			t.Fatalf("video %s has no execution contract", id)
		}
		foundResolution, foundDuration := false, false
		for _, field := range definition.Parameters {
			if field.Role == "duration" {
				foundDuration = true
			}
			if field.Role == "resolution" {
				foundResolution = true
				for _, raw := range field.Enum {
					for _, audio := range []bool{false, true} {
						if _, ok := FixedCredits("video", id, raw.(string), 5, audio, 0); !ok {
							t.Errorf("video %s %v audio=%t is not priced", id, raw, audio)
						}
					}
				}
			}
		}
		if !foundResolution || (!foundDuration && !definition.MotionControl) {
			t.Errorf("video %s cannot quote explicit resolution and duration", id)
		}
	}
}

func TestBillableModelDefaultsCanBeNormalizedAndQuoted(t *testing.T) {
	for id := range billing.Images {
		r := ImageRequest{Model: id, Prompt: "A paper boat"}
		if !NormalizeImageRequest(&r, 0) {
			t.Errorf("image %s rejects its default input", id)
			continue
		}
		resolution, _ := r.Parameters["resolution"].(string)
		if _, ok := FixedCredits("image", id, resolution, 0, false, 0); !ok {
			t.Errorf("image %s default cannot be quoted", id)
		}
	}
	for id := range billing.Videos {
		definition, _ := VideoDefinition(id)
		for _, mode := range definition.Modes {
			r := ark.VideoRequest{Model: id, Mode: mode, Prompt: "A paper boat", Parameters: map[string]any{}}
			if !NormalizeVideoRequest(&r) {
				t.Errorf("video %s/%s rejects its default input", id, mode)
				continue
			}
			duration := r.Duration
			if definition.MotionControl {
				duration = 20 // Motion-control output duration follows the reference video.
			}
			if _, ok := FixedCredits("video", id, r.Resolution, duration, r.GenerateAudio, 0); !ok {
				t.Errorf("video %s/%s default cannot be quoted: %+v", id, mode, r)
			}
		}
	}
}

func TestSeedanceVideoReferenceCredits(t *testing.T) {
	cases := []struct {
		model, resolution string
		seconds, want     int
	}{
		{"seedance-2.0", "480p", 3, 56},
		{"seedance-2.0", "720p", 3, 120},
		{"seedance-2.0", "1080p", 3, 300},
		{"seedance-2.0", "4k", 3, 616},
		{"seedance-2.0-fast", "480p", 3, 34},
		{"seedance-2.0-fast", "720p", 3, 72},
		{"seedance-2.5", "720p", 3, 180},
		{"seedance-2.5", "1080p", 3, 442},
	}
	for _, tc := range cases {
		got, ok := FixedVideoReferenceCredits(tc.model, tc.resolution, 5, tc.seconds)
		if !ok || got != int64(tc.want) {
			t.Errorf("%s %s: %d, %v, want %d", tc.model, tc.resolution, got, ok, tc.want)
		}
	}
	if got, ok := FixedVideoReferenceCredits("seedance-2.5", "480p", 20, 20); !ok || got != 400 {
		t.Fatalf("20s reference and 20s output: %d, %v", got, ok)
	}
	for _, tc := range []struct {
		model, resolution string
		duration, input   int
	}{
		{"wan3.0-video", "720p", 5, 2}, {"seedance-2.0-fast", "1080p", 5, 2},
		{"seedance-2.0", "720p", 5, 0}, {"seedance-2.0", "720p", 5, 16},
		{"seedance-2.0", "720p", 0, 2},
		{"seedance-2.5", "4k", 20, 20}, {"seedance-2.5", "480p", 20, 31},
	} {
		if _, ok := FixedVideoReferenceCredits(tc.model, tc.resolution, tc.duration, tc.input); ok {
			t.Errorf("accepted unpriced request: %+v", tc)
		}
	}
}
