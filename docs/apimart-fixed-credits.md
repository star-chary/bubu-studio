# APIMart 固定积分报价

[价格表](../backend/internal/apimart/billing_models.json)的 `version` 决定当前报价版本。网页菜单、MCP 可选型号和后端报价都会检查 APIMart 型号能否计价。下架的型号保留定义以兼容历史草稿和任务，新任务需重新选择可用型号。旧报价不能用于新版本，新价格不追改已受理任务。

[Muse Video 2.0 Ext](./apimart-muse-video.md) 按秒计价。旧 ID `muse-video-ext` 映射到新型号，新建任务使用新报价。

## 价格与显示范围

[计价逻辑](../backend/internal/apimart/billing.go)使用 APIMart 公开黄金会员价格的静态快照，整数单位为千万分之一美元。图片按张、视频按秒，部分模型另计参考图费用。供应商价格、账号会员等级和汇率都可能变化。

按固定汇率假设 `1 美元 = 7.2 元` 计算单张图片或单段视频的积分。

```text
平台积分 = 2 × 向上取整(12 × APIMart 成本美元 × 7.2)
```

换算使用整数计算，避免浮点边界误差。Nano 批量按单张换算后的积分乘张数。价格表不会自动联网更新，调整价格或计费条件时需核对来源并更换版本。

当前开放 6 个 APIMart 图片选项，分别为 Seedream 5.5、Muse Image、Seedream 5.0 Lite、Seedream 5.0 Pro、Nano Banana 2.1 和 Z Image Turbo。Muse Image 按张计价。Seedream 5.5 从第一张参考图起计价，Seedream Pro 从第二张参考图起计价。其他开放图片模型按所选清晰度的单张价格核算。除 Nano 的 2 / 4 张外，多张生成按独立单图任务提交，页面显示单张积分乘张数的总额；中途余额或报价变化时，可能只提交成功一部分，并停止后续提交。Nano 批量一次冻结总额并提交一次供应商任务。

当前开放 11 个视频模型，包括 Muse Video 2.0 Ext、Seedance 2.5 / 2.0 / 2.0 Fast、Kling V4.5 Preview / 4.0、Wan 3.0 / Prime、MiniMax H3 / H3 Max 和 FLUX 3 Video。视频按已开放的清晰度和指定时长报价。MiniMax 的参考图片按价格表计入。Seedance 视频参考按[参考视频接入](./apimart-video-reference.md)计价。Wan 不开放自动时长。APIMart 参考音频仍未开放。

以下示例对应 `apimart-2026-12-17-v10`，可与[报价测试](../backend/internal/apimart/billing_test.go)核对。

| 选择 | 平台积分 |
| --- | ---: |
| Muse Image，1 张 | 2 |
| Muse Video 2.0 Ext，720p，4 / 10 / 30 秒 | 10 / 22 / 64 |
| Seedream 5.5，1K / 1.5K，0 / 2 张参考图 | 4 / 6 |
| Seedream 5.5，2K，0 / 1 张参考图 | 4 / 6 |
| Nano Banana 2.1 Ext，1K / 2K / 4K，1 张 | 4 |
| Nano Banana 2.1 官方版，1K，2 / 4 张 | 12 / 24 |
| Nano Banana 2.1 官方版，2K，2 张；4K，4 张 | 16；64 |
| Seedream 5.0 Lite，2K，1 张 | 6 |
| Seedream 5.0 Lite，4K，2 张 | 12 |
| Seedance 2.0，720p，5 秒，无参考视频 | 124 |
| Seedance 2.5，480p，20 秒参考视频 + 20 秒输出 | 400 |
| Kling V4.5 Preview，480p / 1080p，5 秒 | 46 / 172 |
| Kling V4.5 Preview，480p / 1080p，45 秒 | 412 / 1544 |

## 价格依据和偏差

- 基础单价参考 [APIMart 价格中心](https://apimart.ai/zh/pricing)和各模型价格页。示例包括 [Muse Image](https://apimart.ai/zh/model/muse-image)、[Muse Video](https://apimart.ai/model/muse-video) 和 [Kling V4.5 Preview](https://apimart.ai/model/kling-v4-5-preview)。
- Nano Banana 2.1 官方多图按[图片输出 Token](https://ai.google.dev/gemini-api/docs/pricing)估算，实际还可能产生输入和思考 Token 费用。Seedream 5.5 按清晰度和参考图数预估，供应商按实际输出像素及参考图数量收费。
- [Seedance 2.5](https://apimart.ai/zh/model/doubao-seedance-2-5) 按每秒估价计算固定积分，上游实际按 Token 结算。以上估算尚未通过真实账单逐项核对。

## 业务与数据流

```text
画布保存选中模型、参数和参考素材
→ POST /api/credits/quote：校验用户、节点、供应商、模型、参数和素材，再计算固定报价
→ 页面展示总积分 → 提交任务时带 acceptedPoints 和 priceVersion
→ 后端再次核价；价格或版本不一致则拒绝、余额不足则拒绝
→ PostgreSQL 同一事务冻结积分、写入任务价格快照和 reserve 流水
→ 队列只提交一次 APIMart，查询原任务并保存结果
→ 成功持久交付时结算冻结的相同积分；明确失败时退回
```

提交结果不明确、查询超窗或结果无法持久保存时，冻结积分标记为 `review`，不得自动重新生成。平台积分不会按供应商最终账单重新计算。账户、流水、任务幂等和结算条件见[测试积分](./test-credits.md)，提交和恢复见[生成队列](./generation-queue.md)。
