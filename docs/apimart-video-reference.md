# APIMart 视频参考与输入计费

新任务中，Seedance 2.0、2.0 Fast 和 2.5 的全能参考支持单独引用视频或混合引用图片和视频。Kling 2.6 / 3.0 Motion Control 已下架，旧任务保留原参数与价格。普通图片参考和单图起始画面见[视频生成](./apimart-video-models.md)。

## 素材与请求

| 型号 | 当前项目的视频输入 | 生成与请求 |
| --- | --- | --- |
| Seedance 2.0 / 2.0 Fast | 最多 3 段，单段至少 2 秒、合计最多 15 秒，短边 480～720 像素 | 用户指定输出时长；视频通过 `video_urls` 提交 |
| Seedance 2.5 | 最多 10 段，单段至少 2 秒，合计最多 30 秒 | 输出可选 480p / 720p / 1080p，时长 4～30 秒。通过 `video_urls` 提交并声明普通参考任务 |

[素材检查](../backend/internal/storage/video_reference.go)要求 MP4 / MOV、H.264 / H.265、24～60 FPS、单个视频不超过 200 MB，另有尺寸、宽高比和总像素约束。Seedance 2.5 没有额外的短边限制，总像素至少 409600，音轨只接受 AAC / MP3。上传成功后仍需按型号核验素材。平台未开放视频编辑、续写或单独音频参考。

APIMart 的 [Seedance 2.5 文档](https://docs.apimart.ai/cn/api-reference/videos/seedance-2-5/generation)要求含真人人脸的素材先进入其素材库审核；项目目前只传自有素材的临时访问地址，**尚未接入 APIMart 素材库和审核流程**，不能保证含真人人脸的参考素材可用。上游还会结合提示词判断任务类型，不匹配时可能异步失败。

## 报价与任务

报价使用服务端保存的时长。参考视频总时长向上取整后加上指定输出秒数，再乘以[价格表](../backend/internal/apimart/billing_models.json)对应清晰度的 `videoInputRates`。无视频参考时只按输出时长使用普通价格。下表按 `apimart-2026-12-17-v10` 的输入与输出各 20 秒计算。

| 模型及输出画质 | 平台固定报价 |
| --- | ---: |
| Seedance 2.5 480p | 400 积分 |
| Seedance 2.5 720p | 896 积分 |
| Seedance 2.5 1080p | 2208 积分 |

Seedance 2.5 的上游每秒价格来自[模型价格页](https://apimart.ai/zh/model/doubao-seedance-2-5)的估算，实际按 Token 结算，平台固定积分不随真实账单重新计算。

```text
选择已保存素材 → 前端检查并请求固定报价
→ 后端校验用户、素材归属、模型和服务端媒体信息 → 展示积分
→ 提交时重新核价 → 同一事务冻结积分、保存任务和素材绑定
→ 后台重新探测素材、核对时长、签发临时地址 → 按型号提交 APIMart
→ 查询任务 → 结果转存 OSS 并登记素材 → 结算冻结积分
```

引用绑定固定素材 key；现有对象 key 随机生成，资产登记对已有 key 不覆盖。素材信息不符或真实文件时长与记录不一致时拒绝向供应商提交。明确失败退回积分；提交结果不确定或转存失败沿用冻结待核查流程。复用 `assets`、`generation_tasks`、`credit_accounts` 和 `credit_ledger`，没有新表或迁移；历史任务保留原报价及版本。

## 验证边界

2026-10-30 和 11-07 的发布使用隔离数据库、模拟供应商及浏览器模拟业务接口核验。未据此验证真实付费生成、账单、素材审核或 OSS 转存。可查[适配器测试](../backend/internal/apimart/video_reference_test.go)和[积分及素材绑定测试](../backend/internal/persistence/apimart_video_reference_test.go)。
