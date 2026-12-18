# Bubu 项目地图

[本地运行与测试](README.md) · [后端入口](backend/README.md) · [管理端入口](admin/README.md) · [部署与回退](docs/deployment.md)

按问题选一行查阅。下表前端路径相对 `frontend/src/`，后端路径相对 `backend/internal/`。HTTP 路由从 `server/router.go` 进入，数据库结构以 `persistence/migrations/` 为准。

## 画布和内容

| 任务 | 代码入口 | 专题 |
| --- | --- | --- |
| 首页、登录与私有画布 | `App.vue`、`views/HomeShell.vue`、`auth/session.ts` → `server/auth.go` | [首页](docs/canvas-library.md) · [鉴权](docs/authentication.md) · [搜索可见性](docs/search-visibility.md) |
| 保存、断线、版本冲突 | `canvas/useCanvasSession.ts` → `api/canvasSaveSocket.ts` → `server/canvas_socket.go` → `persistence/auth.go` | [保存与恢复](docs/persistence.md) |
| 操作节点 | `views/CanvasPage.vue`、`canvas/useMediaNodes.ts`、`canvas/useNodeAlignment.ts` | [复制](docs/node-copy.md) · [删除](docs/node-deletion.md) · [对齐](docs/node-alignment.md) · [文本节点](docs/text-node.md) |
| 框选、分组、整理与缩览 | `canvas/useCanvasGroups.ts`、`canvas/groupLayout.ts`、`components/CanvasMinimap.vue` | [画布分组和缩览](docs/canvas-groups.md) |
| 上传、播放、下载 | `api/assets.ts`、`components/MediaNode.vue` → `server/assets.go`、`storage/` | [OSS](docs/object-storage.md) · [预览](docs/media-preview.md) · [替换](docs/media-replacement.md) · [工具栏](docs/node-media-tools.md) |
| 引用与连线 | `components/PromptEditor.vue`、`canvas/useNodeReferences.ts` → `persistence/prompt.go` | [素材要求](docs/media-references.md) · [编辑标签](docs/prompt-mentions.md) · [生成快照](docs/reference-generation.md) |
| 优化提示词 | `canvas/usePromptOptimization.ts` → `server/prompt_optimization.go` → `apimart/prompt_optimization.go` | [保留引用与撤销](docs/prompt-mentions.md#优化提示词) · [长度与校验](docs/prompt-limits.md) |
| 画布创作助手 | `components/CanvasAssistant.vue` | 页面内的消息演示，独立于提示词优化和 MCP |

## 模型、任务与积分

| 任务 | 代码入口 | 专题 |
| --- | --- | --- |
| 查可选模型、基础参数 | `components/ImageModelSelect.vue`、`models/staticModelCatalog.ts`、`apimart/{image,video}_models.json` | [模型目录](docs/apimart-model-catalog.md) · [参数出处](docs/apimart-parameter-sources.md) |
| 图片生成与批量转存 | `server/images.go`、`persistence/image_batch.go`、`persistence/apimart_image_worker.go` | [图片生成](docs/image-generation.md) · [APIMart 图片](docs/apimart-image-generation.md) |
| 视频生成与参考 | `server/videos.go`、`persistence/video_worker.go`、`ark/`、`apimart/` | [视频](docs/video-models.md) · [中转模型](docs/apimart-video-models.md) · [参考模式](docs/apimart-video-reference.md) · [Muse](docs/apimart-muse-video.md) · [错误](docs/video-errors.md) |
| 排队、重启、提交结果不明 | `persistence/queue.go`、`persistence/worker.go`、`apimart/submission_trace.go` | [队列与恢复](docs/generation-queue.md) · [出站与单次提交](docs/apimart-egress.md) |
| 报价、冻结、结算 | `apimart/billing_models.json`、`apimart/billing.go`、`persistence/credits.go` | [积分账户](docs/test-credits.md) · [中转报价](docs/apimart-fixed-credits.md) |
| 外部 AI 操作画布 | `server/mcp*.go`、`persistence/mcp_*.go` | [MCP 授权、上传与生成](docs/mcp.md) |

网页菜单、MCP 可选项和历史节点回显范围可能不同。核对 MCP 时看 `server/mcp_generation.go`。模型价格和限制按对应版本的代码与配置核实。

## 运营与验证

- [管理端](docs/admin.md) 在 `admin/src/`。打赏从 `components/DonationDialog.vue` 到 `server/donations.go`、`persistence/donations.go`，管理员审核后发分。收款码配置见 `donation_payment_codes.go`。
- [提示词库](docs/prompt-library.md) 从 `views/PromptLibrary.vue` 和管理端 `PromptsPage.vue` 进入，后端见 `server/prompt_library.go`。
- 浏览器测试在 `frontend/tests/`、`admin/tests/`，Go 测试与实现同目录。`design/` 只保留早期原型。追查旧版本时见 [历史记录入口](docs/deployment.md#历史记录)。
