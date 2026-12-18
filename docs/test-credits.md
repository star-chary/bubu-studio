# 测试积分的发放、冻结与结算

方舟和 APIMart 共用站内积分账户，分别定价。供应商账单需要单独核对。

## 用户操作与数据流

```text
画布选择模型、输入提示词和参考素材
→ 前端 POST /api/credits/quote 请求报价
→ 后端检查登录身份、画布／节点／参考素材归属，按有效输入计算积分
→ 前端显示本次积分及可用／冻结余额
→ 用户提交图片或视频生成，请求带上报价积分和价格版本
→ 后端重新核价，在一笔 PostgreSQL 事务中冻结积分、写入任务与冻结流水
→ 队列按任务中保存的供应商调用模型并转存结果
→ 成功持久交付后结算，明确失败退回，结果不确定时保持冻结待核查
```

`credit_accounts` 保存用户可用和冻结余额，`credit_ledger` 记录 `grant`、`reserve`、`settle`、`release` 及操作后余额。`generation_tasks` 保存本次积分、价格版本和积分状态。旧任务标记 `legacy`，不追补扣分。

账户余额更新、任务创建和冻结流水在同一事务中提交。余额不足时不创建任务，也不进入模型队列；数据库的条件更新阻止并发提交超出余额。相同 `taskId`、相同输入重复提交只返回原任务；不同输入复用 ID 返回冲突。价格调整不改变已创建任务的价格快照。

## 注册赠分

```text
新邮箱提交 POST /api/auth/login
→ 后端校验邮箱、密码及请求来源
→ PostgreSQL 事务插入 users（邮箱唯一）
→ 仅在用户行确实新建成功时，插入 credit_accounts（可用 200、冻结 0）
→ 插入一条 credit_ledger grant +200（幂等键 signup-welcome-v1:<userId>）
→ 同一事务插入 user_sessions 后提交，浏览器获得 HttpOnly Session Cookie
→ Vue 观察到已登录，GET /api/credits 显示服务端余额
```

如果赠分或会话写入失败，整个注册事务回滚。邮箱唯一约束决定哪个请求成功创建用户，流水的幂等键防止重复赠送。已有邮箱登录时不补发。邮箱尚未验证，单进程限流仍有批量换邮箱或 IP 领取赠分的风险，详见[登录与鉴权](./authentication.md)。

[旧账号补发工具](../backend/cmd/grant-test-credits/main.go)仅适用于库中恰好有一个用户且该用户已启用、未获注册赠分的情况。工具启动时会连接数据库并执行迁移，默认只预览发放，显式加 `--apply` 才会幂等补发 200 分。日常发分走管理端。

## 管理员发分和打赏审核

- [管理员](./admin.md)可向用户发放积分。请求 ID 用于防止重复入账，余额与带操作者和原因的流水一同提交。
- 用户通过 `POST /api/donations/draft` 创建或获取打赏草稿，提交凭证后进入 `pending`。支付截图随申请保存在 PostgreSQL，提交凭证不会自动增加积分。
- 管理员通过 `POST /api/admin/donations/:id/review` 人工核对，选择要求补充信息、拒绝或确认到账。确认时锁定申请并校验版本，同一事务写入核实金额、支付流水号、发放积分和关联的积分流水。
- [打赏表](../backend/internal/persistence/migrations/011_donations.sql)按渠道和支付流水号限制重复登记，[审核逻辑](../backend/internal/persistence/donations.go)使用 `donation-grant:<申请 ID>` 防止同一申请重复发分。

## 两种报价来源

- [APIMart 固定积分](./apimart-fixed-credits.md)按静态价格表计算。Nano Banana 2.1 的 2 / 4 张使用一次总报价、一次冻结，全部图片持久保存成功才结算。结果缺失、数量不符或保存失败时保留冻结待核查。
- [方舟报价](../backend/internal/persistence/credits.go)采用 `2 × 向上取整(12 × 预估人民币成本)`。Lite 每张 6 分，Pro 1K / 1.5K 起价 8 分，2K 起价 16 分，从第二张参考图起每张增加 0.02 元估算成本。多张按单图任务分别冻结和结算，中途可能只有部分任务受理。视频见[方舟视频模型](./video-models.md)。

## 结算边界

| 情况 | 积分处理 |
| --- | --- |
| 已冻结、排队中或生成中 | 留在冻结余额，尚未最终消费 |
| 生成结果持久保存为平台资源并可交付 | 从冻结余额结算，产生 `settle` 流水 |
| 尚未调用供应商即失败，或供应商明确拒绝／明确失败 | 退回可用余额，产生 `release` 流水 |
| 提交／调用结果不确定、执行中断，或视频转存失败 | 任务积分状态改为 `review`，保留冻结，等待人工核查；本版没有自动解冻接口 |
| 图片只获得临时供应商 URL，未保存为平台资源 | 保留冻结并标记 `review`；供应商可能已经计费，等待核查 |

任务终态及积分结算／退回在同一数据库事务中更新；重复完成不会重复扣分或退分。视频 `storage_failed` 可以按既有流程只重试转存，不重新调用模型；成功保存后才结算。图片转存失败目前返回临时地址、保持积分冻结，没有同类的只重试保存入口。

## 接口与错误

所有接口要求有效 Session；写请求仍要求来源和 CSRF 校验。余额和流水只查询当前登录用户，不接受任意用户 ID。

| 接口 | 当前作用 |
| --- | --- |
| `GET /api/credits` | 返回 `{available,reserved}`；无账户记录时两项均为 0 |
| `GET /api/credits/ledger?limit=20&offset=0` | 返回 `{entries,hasMore}`；每页 1～100 条 |
| `POST /api/credits/quote` | 传 `kind` 和与生成相同的输入，返回 `{points,priceVersion}` |
| `POST /api/images/generations`、`POST /api/videos/generations` | 在原请求中增加 `acceptedPoints`、`priceVersion`；后端重新核价后冻结并入队 |

生成提交中的关键拒绝：`404 NOT_FOUND` 表示画布、节点、参考资源或任务不属于当前用户／不存在；`402 CREDITS_INSUFFICIENT` 表示可用积分不足；`409 CREDIT_QUOTE_CHANGED` 表示报价已变化，需重新确认。相同节点已有未完成任务等冲突仍返回 409。以上拒绝均发生在供应商调用前。前端会显示本次报价、余额和不足提示；服务端检查是最终约束，无法通过绕过按钮直接生成。

## 验证边界

[积分测试](../backend/internal/persistence/credits_test.go)、[APIMart 报价测试](../backend/internal/persistence/apimart_credits_test.go)和[打赏审核测试](../backend/internal/server/donations_test.go)覆盖余额、流水、幂等与权限。隔离数据库和模拟供应商测试无法证明真实付款、上游账单或 OSS 交付成功。
