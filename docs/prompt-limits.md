# 图片和视频提示词长度

2026-12-17 通过 APIMart 文档 MCP 核对中英文生成接口。按当前可选模型整理。未写明上限的模型允许直接提交，由供应商判断。字数建议不作为拒绝条件。

| 类型 | APIMart 模型及接口文档 | 平台处理 |
| --- | --- | --- |
| 视频 | [Muse Video 2.0 Ext](https://docs.apimart.ai/cn/api-reference/videos/muse-video-ext/generation) | 未注明上限。新旧 ID `muse-video-2-ext` 和 `muse-video-ext` 使用相同规则 |
| 视频 | [Seedance 2.5](https://docs.apimart.ai/cn/api-reference/videos/seedance-2-5/generation) | 未注明上限 |
| 视频 | [Seedance 2.0 和 2.0 Fast](https://docs.apimart.ai/cn/api-reference/videos/seedance-2-0/generation) | 4000 字符。文档建议 500 字符 |
| 视频 | [Kling V4.5 Preview](https://docs.apimart.ai/cn/api-reference/videos/kling-v4.5-preview/generation)、[Kling V4.0](https://docs.apimart.ai/cn/api-reference/videos/kling-v4/generation) | 未注明上限 |
| 视频 | [Wan 3.0 和 Prime](https://docs.apimart.ai/cn/api-reference/videos/wan3.0-video/generation) | 20000 字符。供应商会自动截断超出的部分，平台提前提示并保留原稿 |
| 视频 | [MiniMax H3](https://docs.apimart.ai/cn/api-reference/videos/minimax-h3/generation)、[H3 Max](https://docs.apimart.ai/cn/api-reference/videos/minimax-h3/max) | 7000 字符 |
| 视频 | [FLUX 3 Video](https://docs.apimart.ai/cn/api-reference/videos/flux-3-video/generation) | 未注明上限 |
| 图片 | [Seedream 5.5](https://docs.apimart.ai/cn/api-reference/images/seedream-5-5/generation)、[5.0 Lite](https://docs.apimart.ai/cn/api-reference/images/seedream-5-lite/generation)、[5.0 Pro](https://docs.apimart.ai/cn/api-reference/images/seedream-5-0-pro/generation) | 未注明硬上限。5.0 Pro 建议控制在 600 个英文单词以内 |
| 图片 | [Muse Image](https://docs.apimart.ai/cn/api-reference/images/muse-image-ext/generation)、[Nano Banana 2.1 含 Ext](https://docs.apimart.ai/cn/api-reference/images/gemini-nano-banana-2.1/generation) | 未注明上限 |
| 图片 | [Z Image Turbo](https://docs.apimart.ai/cn/api-reference/images/z-image-turbo/generation) | 800 字符 |

火山方舟直连的图片和视频继续使用平台原有的 2000 字符上限，包括旧画布中的视频模型。

## 实现与边界

- 前后端共用 `backend/internal/apimart/{image,video}_models.json` 中的 `maxPromptCharacters`。缺省表示平台不设字数上限。Bubu 的 `list_generation_models` 对有限制的模型返回同名字段。
- 报价和生成先拼接引用的文本，再按素材顺序将标签转换为供应商使用的编号。去除首尾空白后按 Unicode 码点计数，包括段落间的换行。切换模型不裁剪原文。
- 提示词草稿不再单独限制 10000 字。画布快照、报价、生成和远程 MCP 仍分别受 2 MiB 请求体限制。独立文本节点仍有 10000 个 UTF-16 代码单元的输入上限。结构化提示词最多 1000 个片段。
- 主动点击优化时，优化服务单独限制输入为 32000 个字符（含临时占位符）及 128 KiB 请求体，输出预算为 4096 tokens。失败时保留原稿。直接生成无需经过优化服务。
