# Muse Video 2.0 Ext 视频生成

2026-12-17 升级到 [Muse Video 2.0 Ext](https://docs.apimart.ai/cn/api-reference/videos/muse-video-ext/generation)。画布和 MCP 只列出 `muse-video-2-ext`。旧型号 `muse-video-ext` 使用相同的参数、价格和素材限制。旧画布无需迁移，新请求发送新 ID。已创建任务仍按原任务 ID 和积分记录处理。

支持文生视频、首帧图生视频和 1–10 张图片的全能参考。首帧模式向供应商发送一张图并指定 `generation_type=first_frame`，全能参考明确发送 `generation_type=reference`，防止第一张图被当成首帧。图片原始文件合计不超过 11 MiB。参考视频和音频未开放。

默认生成 10 秒，可选 4–30 整秒。每次返回一段 720p 有声 MP4。可选自动或 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9 比例。自动时省略 `aspect_ratio`，无图默认 16:9，有图跟随参考图。

## 数据与计费流程

```text
视频节点选择 Muse Video，填写提示词及可选参考图
→ 后端验证画布归属、参数和已登记素材，返回固定积分报价
→ 用户提交后，事务冻结积分并保存任务与参数快照
→ 后台读取并校验实际参考文件、生成临时访问地址
→ 向 APIMart 提交一次，使用平台任务 ID 作为 Idempotency-Key
→ 持续查询同一个供应商任务，成功后转存至现有 OSS 和素材表
→ 平台回填节点；持久保存成功后结算积分
```

模型的声音参数固定为真并隐藏；上游请求省略声音字段，采用模型默认的有声输出。提交状态不明时保留原任务和待核查积分，不自动重发；视频已生成但转存失败时可重试保存，不重新生成。复用现有 `generation_tasks`、`assets`、积分账户和流水，无新增数据库表或迁移。

依据 [APIMart 模型价格页](https://apimart.ai/model/muse-video) 的 720p 黄金价每秒 0.012 美元，按请求时长换算后，4 秒为 10 积分，10 秒为 22 积分，30 秒为 64 积分。实际账单尚未核对。

2026-11-10 的验证针对旧版 Muse，采用隔离数据库、模拟供应商和只读模型检查，未验收 2.0 Ext 的付费生成及实际 OSS 转存。兼容性与报价用例见[Muse 视频测试](../backend/internal/persistence/muse_video_test.go)。
