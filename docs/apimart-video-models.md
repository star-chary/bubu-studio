# APIMart 视频生成

网页视频菜单只展示满足[固定积分报价](./apimart-fixed-credits.md)并允许生成的 APIMart 型号。后端和 MCP 仍保留[方舟视频](./video-models.md)。[视频定义](../backend/internal/apimart/video_models.json)记录每个型号的 `modes`、参数、素材数量和字段映射。

## 功能与交互

视频节点按「模型 → 功能 → 参数」选择。文生视频、全能参考和图生视频按型号能力启用。旧画布保留历史型号和草稿。新任务都需要非空提示词。

- 空输入时也可先选择模型支持的功能；缺提示词或素材只限制生成按钮。
- 切换模型保留兼容功能；不兼容时优先文生视频，否则使用该型号的第一个受支持功能。历史无模式的方舟节点仍按全能参考恢复。
- 文生不提交素材，但保留原参考草稿与连线；提示词中的素材标签须先移除。
- 全能参考支持普通参考图片。Seedance 2.0 / Fast / 2.5 也支持[参考视频](./apimart-video-reference.md)。APIMart 不接受参考音频。Kling V4.5 Preview 和 FLUX 3 Video 只支持文生及单张首帧图生。
- 图生只提交用户明确指定的一张起始图片。切换功能不自动选取第一张旧参考图；用户可以点击参考缩略图的「设为起始图」，或在图生模式下主动选择图片。其他参考素材仍保留，但不参与本次请求。
- 起始图片保存在节点 `firstFrameId` 中，随现有画布快照保存；删除参考关系时一并清理。任务素材绑定使用 `role: "first_frame"`，不会把内容参考自动解释为首帧。

## 静态契约与请求流程

Go 嵌入视频定义，Vue 构建时导入。进入画布不请求模型目录或能力接口。前端根据定义组装请求，后端在报价和提交时再次校验。

```text
节点模型、功能、参数与明确的起始图片
  → 前端输入校验，保存画布
  → POST /api/credits/quote → 展示固定积分 → POST /api/videos/generations
  → Session / CSRF / 画布归属 / 已保存型号校验
  → 按共同静态契约验证功能、原生 parameters、素材角色
  → 复核报价并在事务中冻结积分，固定任务 provider、model、mode、parameters 和素材绑定
  → 后台签发自有素材地址，按型号转换为供应商字段
  → 一次提交 APIMart → 查询原任务 → 转存 OSS
  → 素材与结果落库 → 原节点播放、刷新恢复
```

请求的可选 `parameters` 只接受开放的基础字段。历史没有此字段的 Seedance 任务继续读取原有比例、清晰度、时长和音频字段。未知高级字段不转发；已有草稿高级值仍保留。

- 供应商可能使用 `size` 或 `aspect_ratio` 表示画幅。设有 `omitImageRatio` 的型号在图生时不传比例，画布隐藏控件并保留文生选项。
- [Muse Video 2.0 Ext](./apimart-muse-video.md) 通过 `generation_type` 区分首帧和普通参考。其他型号可能使用带角色的图片数组或 `first_frame_image`。具体字段见[参数来源](./apimart-parameter-sources.md)和[请求转换](../backend/internal/apimart/video_models.go)。
- [供应商路由](../backend/cmd/server/video_providers.go)按已受理任务的供应商选择客户端，旧任务缺少供应商时按方舟处理。APIMart 客户端不可用时不会切到方舟。

## 验证边界

[网页模拟回归](../frontend/tests/apimart-video.spec.ts)覆盖功能选择、参考、报价、提交和刷新恢复。[供应商请求测试](../backend/internal/apimart/videos_test.go)和[单次提交保护测试](../backend/internal/apimart/submission_safety_test.go)覆盖请求转换、轮询和异常响应。

2026-10-25 使用合成素材实际验证了 Seedance 2.5 的文生和图片参考各一个任务。10 月 26 日按当时的 22 个型号各验收一种代表性功能，完成转存、播放和刷新恢复。这些任务早于固定积分上线，不能证明后续新增型号、当前价格或所有参数组合已经通过真实生成验收。历史逐项结果可查此文件的 Git 历史。

真实验收可能产生费用，需先明确授权范围。观察超时不能说明上游未受理，只能核查原任务，禁止另建替代任务。单次提交、轮询和保存恢复见[生成队列](./generation-queue.md)。
