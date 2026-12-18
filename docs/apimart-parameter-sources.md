# APIMart 基础参数来源

供应商文档用于核对上游字段。项目开放范围由[静态目录](./apimart-model-catalog.md)和[固定积分报价](./apimart-fixed-credits.md)共同决定。具体默认值、枚举、数量上限和条件联动保存在代码中。

## 图片

[网页参数](../frontend/src/models/staticModelCatalog.ts)决定交互选项，[图片定义](../backend/internal/apimart/image_models.json)和[请求转换](../backend/internal/apimart/images.go)决定后端可接受并发送的字段。详见[图片生成](./apimart-image-generation.md)。

| 供应商文档 | 项目采用的规则 |
| --- | --- |
| [Seedream 5.5](https://docs.apimart.ai/cn/api-reference/images/seedream-5-5/generation) | 普通单图生成。自动比例时把清晰度作为 `size`，省略 `resolution` |
| [Muse Image](https://docs.apimart.ai/cn/api-reference/images/muse-image-ext/generation) | 自动比例时省略 `aspect_ratio`，不传清晰度 |
| [Seedream 5.0 Lite](https://docs.apimart.ai/en/api-reference/images/seedream-5-lite/generation) | 自动比例需要参考图。多张拆成独立单图任务 |
| [Seedream 5.0 Pro](https://docs.apimart.ai/en/api-reference/images/seedream-5-0-pro/generation) | 每次单张，参考图从第二张起另计费 |
| [Nano Banana 2.1](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-2.1/generation) | 单张走 Ext，2 / 4 张使用一次多图请求 |
| [Z Image Turbo](https://docs.apimart.ai/en/api-reference/images/z-image-turbo/generation) | 仅文生图 |

## 视频

[视频定义](../backend/internal/apimart/video_models.json)记录每个型号的文档链接和参数，[请求转换](../backend/internal/apimart/video_models.go)区分首帧和普通参考素材。新任务要求可报价的明确时长，旧任务可能保留自动时长。详见[视频生成](./apimart-video-models.md)。

| 供应商文档 | 项目采用的规则 |
| --- | --- |
| [Muse Video 2.0 Ext](https://docs.apimart.ai/cn/api-reference/videos/muse-video-ext/generation) | `generation_type` 区分普通参考和首帧。[旧 ID 兼容说明](./apimart-muse-video.md) |
| [Seedance 2.5](https://docs.apimart.ai/en/api-reference/videos/seedance-2-5/generation) | 默认 480p，比例字段为 `size`，视频输入规则见[参考视频](./apimart-video-reference.md) |
| [Seedance 2.0 和 Fast](https://docs.apimart.ai/en/api-reference/videos/seedance-2-0/generation) | 使用 `generate_audio`，参考视频需检查短边像素 |
| [Kling V4.5 Preview](https://docs.apimart.ai/en/api-reference/videos/kling-v4.5-preview/generation) | 文生及单张首帧，固定有声，图生省略比例 |
| [Kling 4.0](https://docs.apimart.ai/en/api-reference/videos/kling-v4/generation) | 普通图片参考和首帧分别使用 `image_urls` 和 `first_frame_image` |
| [Wan 3.0 和 Prime](https://docs.apimart.ai/en/api-reference/videos/wan3.0-video/generation) | 按素材角色提交图片，图生省略比例 |
| [MiniMax H3](https://docs.apimart.ai/en/api-reference/videos/minimax-h3/generation)、[H3 Max](https://docs.apimart.ai/en/api-reference/videos/minimax-h3/max) | 参考图免费张数和支持的清晰度因型号而异 |
| [FLUX 3 Video](https://docs.apimart.ai/en/api-reference/videos/flux-3-video/generation) | 文生及单张首帧，不开放普通图片参考 |

提示词限制与上游资料见[提示词长度](./prompt-limits.md)。历史型号的上游来源仍可从静态定义的 `document` 字段或 Git 历史查询。
