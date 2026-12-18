# 方舟视频模型与历史画布兼容

网页视频菜单只提供 [APIMart 视频](./apimart-video-models.md)。方舟视频仍用于既有节点和 [MCP 模型列表](../backend/internal/server/mcp_generation.go)，后端通过[方舟模型定义](../backend/internal/ark/videos.go)校验。错误码及参考序号见[方舟视频错误分类](./video-errors.md)。

## 方舟模型

| 模型 | 方舟 Model ID | 输出时长 | 参考图片 | 参考视频 | 参考音频 | 纯音频参考 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Seedance 2.5 | `doubao-seedance-2-5-260628` | 4～30 秒 | 最多 30 张 | 最多 10 段，合计 ≤30 秒 | 最多 10 段，合计 ≤30 秒 | 可用 |
| Seedance 2.0 | `doubao-seedance-2-0-260128` | 4～15 秒 | 最多 9 张 | 最多 3 段，合计 ≤15 秒 | 最多 3 段，合计 ≤15 秒 | 需另有图片或视频 |
| Seedance 2.0 fast | `doubao-seedance-2-0-fast-260128` | 4～15 秒 | 最多 9 张 | 最多 3 段，合计 ≤15 秒 | 最多 3 段，合计 ≤15 秒 | 需另有图片或视频 |
| Seedance 2.0 mini | `doubao-seedance-2-0-mini-260615` | 4～15 秒 | 最多 9 张 | 最多 3 段，合计 ≤15 秒 | 最多 3 段，合计 ≤15 秒 | 需另有图片或视频 |

视频和音频分别计算总时长；单段在 2.5 为 2～30 秒，在 2.0 系列为 2～15 秒。四款模型均提供文生视频和全能参考、480p／720p、`adaptive` 加六种固定比例，以及生成声音开关。画布素材的上传格式、大小及基础媒体校验仍遵循项目已有的较保守规则；上传成功不等于符合模型参考要求。[方舟模型能力](https://docs.volcengine.com/docs/ark/video-generation-tutorial?lang=zh)、[创建任务参数](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh)

## 用户操作与数据流

```text
方舟视频节点配置生成类型、时长、画质、比例及声音
→ 节点草稿保存 videoModel / videoMode / videoOptions
→ 前端用同一份输入请求 /api/credits/quote
→ 后端检查画布、节点、参考资源归属及模型规则，并返回积分与价格版本
→ 提交任务时后端重新核价，在同一数据库事务中冻结积分、保存输入快照和排队任务
→ 后台按模型重新读取并检查真实参考文件；文生视频不读取参考文件
→ 后端使用平台方舟账户创建和查询任务
→ 成功转存到 OSS 并登记资源后结算积分；明确失败退回，不确定结果保留冻结待核查
```

文生视频必须有非空提示词，请求不带 `references`，提示词中的 `@` 素材标签也不能提交。切到文生视频时，画布上原有参考连线作为草稿保留，界面明确提示本次不会使用；切回全能参考后可继续编辑。全能参考至少需要一项合格素材，提示词可为空。切换到较短时长模型时，节点时长会收敛到新模型上限；已连接而超出新模型限制的素材不会偷偷删除，报价和生成会显示原因并阻止提交。

2.5 的全能参考请求带 `omni_reference_task_type=reference` 和 `output_format=mp4`；2.0 系列省略这两个仅适用于 2.5 的字段。纯文生视频只发送文本内容。当前全能参考表示参考素材生成新视频；编辑和延长输入视频属于其他任务类型，未作为当前功能承诺。[方舟创建任务 API](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh)

旧画布若没有 `videoModel` / `videoMode`，按 Seedance 2.5／全能参考读取，已提交任务继续保留当时的模型、参数和积分价格版本。模型及生成类型存于现有画布快照，任务输入和积分冻结使用既有表，本次没有新增数据库表或迁移。浏览器只接收本项目任务状态和最终资源地址，不接收方舟密钥或可长期访问的供应商下载地址。

## 积分报价

[方舟报价逻辑](../backend/internal/persistence/credits.go)按 `2 × 向上取整(12 × 预估人民币成本)` 计算。下表为 `test-2026-10-09-v3` 的 16:9、5 秒、无输入视频示例。是否有图片或音频参考不改变该表的无视频输入档位。[方舟定价依据](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh)

| 模型 | 480p 测试积分 | 720p 测试积分 |
| --- | ---: | ---: |
| Seedance 2.5 | 82 | 182 |
| Seedance 2.0 | 56 | 120 |
| Seedance 2.0 fast | 46 | 96 |
| Seedance 2.0 mini | 28 | 60 |

含输入视频时按另一档单价、输入视频时长和最低 token 用量估算；`adaptive` 按该画质可能的最大面积估算，避免低报。报价是平台积分规则，不等于方舟最终账单。方舟说明准确 token 用量以任务结果的 `usage.completion_tokens` 为准，当前尚未建立真实账单对账样本；后续应在真实验收时核对估算与账单，再发布新价格版本，不能追改旧任务。[方舟定价与最低用量说明](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh)

[模型测试](../backend/internal/persistence/video_models_test.go)和[请求测试](../backend/internal/ark/videos_test.go)覆盖模型参数、报价、参考规则及请求格式。历史方舟 2.5 的真实验证见[引用生成](./reference-generation.md)。模拟测试不能证明其他型号的账户授权或真实效果。
