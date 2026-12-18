# 从提示词和引用到生成任务

[提示词编辑器](./prompt-mentions.md)用 `promptParts` 保存文字和媒体标签，标签绑定稳定的来源节点 ID。[媒体引用](./media-references.md)用 `referenceIds` 记录附件顺序。独立[文本节点](./text-node.md)通过 `textReferenceIds` 引用，生成时按顺序拼入提示词。手写的 `@名字` 保持普通文本。

## 提交和回填

```text
编辑器草稿和参考连线
→ 固定本次提示词、参数、有序素材 Key 和用途，保存画布
→ 登录及归属检查，按型号校验输入、绑定素材、编译标签并报价
→ 提交时复核报价，事务冻结积分并写入 generation_tasks
→ 后台核验实际文件并签发临时读取地址
→ 按任务供应商提交生成，查询异步任务，转存结果到 OSS
→ 数据库事务登记素材、更新任务并处理积分
→ 浏览器轮询本项目任务接口，结果回填原节点
```

[后端输入处理](../backend/internal/persistence/generation_input.go)按附件顺序为图片、视频和音频分别编号。比如方舟收到「图片、视频、图片」，对应图片 1、视频 1、图片 2。相同来源被多次提及只绑定一份素材，APIMart 视频标签按型号转换。编译后的文字还要满足[提示词长度](./prompt-limits.md)限制。

已受理任务保留 `input`、`bindings` 和 `compiledPrompt` 快照。后续重命名、替换素材、改动参考或切换供应商都不会改写原任务。连线不触发自动生成。

## 接口与素材

- 图片使用 `POST /api/images/generations`，以有序 `referenceKeys` 绑定其他已保存的图片。方舟参考图签名有效期为 10 分钟，APIMart 异步图片为 2 小时。详见[方舟图片](./image-generation.md)和[APIMart 图片](./apimart-image-generation.md)。
- 视频使用 `POST /api/videos/generations`，参考项包含 `nodeId`、`assetKey`、`kind` 和可选 `role`。图生模式必须明确指定一张 `first_frame`，文生不传素材。[视频素材检查](../backend/internal/storage/video_generation.go)核验实际文件后签发 2 小时临时地址。详见[APIMart 视频](./apimart-video-models.md)和[方舟视频](./video-models.md)。
- 两种生成均可提交 `promptParts`，使用 `taskId` 保证幂等。相同 ID、相同输入返回原任务，复用 ID 改输入返回 409。报价和提交字段见[测试积分](./test-credits.md)。
- 前端通过 `GET /api/tasks/:taskId` 和 `GET /api/canvases/:canvasId/tasks` 追踪及恢复。视频转存失败只重试保存，提交结果不明时不得自动重新生成。状态和超窗处理见[生成队列](./generation-queue.md)。
- OSS 与 PostgreSQL 之间没有跨系统事务。写入文件后、完成数据库登记前的异常可能留下孤立对象。

## 验证边界

2026-10-03 的方舟验收实际生成了一张 Lite 引用图片和一段 Seedance 2.5 视频。视频输入图片、视频、音频各一份，验证了 OSS 转存、刷新播放和 Range 206。该样例不能覆盖其他型号、当前计费或 APIMart。

现行回归见[提示词标签](../frontend/tests/prompt-mentions.spec.ts)和[视频参考规则](../frontend/tests/video-reference-rules.spec.ts)。出现不确定结果时按原任务 ID 核查，禁止通过重跑验收补交。
