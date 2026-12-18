# 方舟图片生成

网页中的方舟 Lite / Pro 支持文生图和图生图。每张图片独立核价、冻结和执行。APIMart 使用[独立的图片参数和批量规则](./apimart-image-generation.md)，双方均通过[测试积分](./test-credits.md)结算。

## 使用方式

上传图片并等待“保存中…”消失、确认没有保存失败提示 → 新建图片节点 → 点击“参考”选择素材 → 输入编辑要求 → 选择模型，点击参数摘要设置分辨率、比例和数量 → 确认总积分并生成。也可参考已成功转存的生成图片。面板编号对应模型的参考图顺序，可在提示词中使用“图一”“图二”。第一张结果回填当前目标节点，其余结果写入新增图片节点，保留参考关系和原素材；没有参考时沿用文生图。

保存中、失败、未保存或源节点仍在生成 / 加载时禁止提交，并说明原因。Lite 最多 14 张参考，Pro 最多 10 张，切换模型后立即重新检查。参考图数量与本次生成数量分别计算，每个独立任务都使用相同的参考快照。

## 模型参数

| 模型 | 分辨率 | 比例 | 本次张数 |
| --- | --- | --- | --- |
| Seedream 5.0 Lite | 2K、3K、4K | 1:1、9:16、16:9、3:4、4:3、3:2、2:3、21:9、自动 | 1、2、4 |
| Seedream 5.0 Pro | 1K、1.5K、2K | 同上 | 1、2、4 |

依据 [方舟图片生成 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh) 于 2026-10-09 核对。固定比例由后端 `ark/image_options.go` 按模型专属表转换成 `size=宽x高`，例如 Lite 2K 16:9 为 `2848x1600`，Pro 为 `2816x1584`。自动比例发送分辨率档位，让模型决定宽高。旧节点和省略参数的旧请求保持 2K／自动／单张；切换模型时保留可兼容选项，不支持的分辨率回到 2K。

前端模型定义负责展示和切换校正；后端独立校验，不能通过修改请求向 Pro 提交 4K 或向 Lite 提交 1K。弹层支持键盘、Esc 分层关闭、菜单互斥和小屏定位。

## 实际流程

```text
前端 referenceIds 按顺序解析为来源节点的 asset.key
 → 按提示词、模型、imageOptions、referenceKeys 请求 POST /api/credits/quote
 → 点击生成时核对输入和张数，创建并保存所需输出节点
 → 每个节点依次提交 POST /api/images/generations
 → 后端校验输入、归属及报价，事务冻结积分、写入流水和 queued 任务，返回 202
 → 图片执行槽领取并准备素材，写 preparing / running；其他任务持久化排队（同节点仅一个未完成任务）
 → Storage 检查同画布、其他节点、图片路径和重复输入
 → 读取私有 OSS 图片头，检查实际格式、大小和尺寸
 → 签发每张图片 10 分钟有效的 OSS GET 地址
 → Ark Client 将地址列表作为 image、模型对应尺寸作为 size 交给方舟
 → 模型读取参考图，返回单张结果的临时地址
 → 记录模型结果与 saving 状态，再下载保存到 generated/images
 → 事务登记资源与 succeeded 任务，前端查询后在原节点展示
```

签名 URL 让模型临时读取指定私有文件，不需要公开整个桶。它只在后端与模型之间使用，不返回前端，不写入日志或验收记录。浏览器的 `blob:` 和本机预览接口无法被云端模型读取，前端因此提交资源 Key，由后端转换。

`referenceIds` 是当前编辑关系，`generation.referenceKeys` 是已提交的资源快照。等待期间修改提示词、模型或参考只影响下次请求；来源重新生成会分配新 Key，已提交的旧文件保持可读。连线不是自动执行的任务依赖，修改来源不会自动触发目标生成。

节点草稿的 `imageOptions={resolution,ratio,count}` 保存到现有画布 JSON；任务 `input.imageOptions={resolution,ratio}` 固定每张图片的生成参数，数量不进入供应商请求。新增结果节点默认为 1 张，避免单独重试时再次批量创建。总报价为单张报价 × 张数，生成前拦截总余额不足；每张仍由后端事务独立核价、冻结和结算，不是整批原子事务。提交失败会停止后续提交，已接收任务继续执行，未提交节点保留草稿并可单独生成；响应不确定时仍只查询或重送同一个任务 ID，不重复创建新任务。刷新仅恢复已提交任务，不会自动补交未提交的草稿。

## 接口与约束

`POST /api/images/generations` 要求有效登录和 CSRF 校验。方舟输入含 UUID `taskId`、`prompt`、`canvasId`、`nodeId`、`acceptedPoints`、`priceVersion`，可选 `model`、`referenceKeys`、`promptParts`、`imageOptions: {resolution,ratio}`。省略参考或空数组为文生图。素材需已登记到当前画布，只接受当前环境内其他图片节点的完整 Key。不得提交任意 URL、Base64、自定义像素尺寸或模型密钥。

图生图要求 OSS 已启用、参考素材已保存。本期支持 PNG、JPEG、WebP、GIF、BMP，单张不超过项目上传限制 20 MiB。前后端都检查宽高大于 14 像素、宽高比 1:16～16:1、总像素不超过 3600 万。后端用 Go 图片解码器读取最多 1 MiB 文件头，不分配完整像素缓冲；异常或过大的头部会提示转换为 PNG/JPEG。AVIF 可以上传预览，但不作为本期模型参考。

参数依据[官方图片生成 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh)：参考图使用 `image` 数组；每个任务仍只接受恰好一个结果。Lite 显式 `sequential_image_generation=disabled`，Pro 省略不支持的组图和流式参数。本次多张是多个独立任务，不使用 Lite 的原生关联组图能力。OSS Go SDK V2 使用 `Presign(GetObjectRequest, PresignExpires(10*time.Minute))` 签发地址。

参考准备最多 30 秒，模型调用最多 180 秒，转存最多 90 秒。[生成队列](./generation-queue.md)对模型调用和结果转存分别限流。方舟图片在 `running` 期间重启时标记 `interrupted`，`saving` 状态只继续保存结果。

## 失败与验证

- 参考无效、超限或读取失败：在调用模型前拒绝。
- 模型失败：保留已有结果和草稿，允许用户修正后再次提交。
- 生成成功但转存失败：返回临时图片与保存失败提示，不重新调用模型。
- 数据库模式刷新恢复节点 / 参数 / 关系和任务，未上传成功的本地文件显示重新上传提示。已有 Session 登录、CSRF 与画布所有权校验，路径校验是额外约束。

2026-09-23 的 Lite 单图实测覆盖一张参考图、一次生成、OSS 转存及画布展示。2026-10-09 正式 HTTPS 核对参数、真实积分报价和保存恢复，未提交生成或上传请求。批量生成使用模拟供应商测试。见[参数测试](../backend/internal/persistence/image_options_test.go)和[部署记录](./deployment.md)。

[图生图回归](../frontend/tests/image-to-image.spec.ts)与[生成回归](../frontend/tests/generation.spec.ts)使用模拟接口。真实验收需单独核对供应商任务、费用和 OSS 文件。
