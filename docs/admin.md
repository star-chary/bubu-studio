# BuBu 后台管理

[管理前端](../admin/README.md)在 `/admin/` 提供用户管理、提示词管理、打赏审核和收款码配置。管理端与画布共用 Go 服务、PostgreSQL 和网页 Session。正式站点的写操作直接影响线上账号，须核实目标环境和用户 ID。

## 身份与权限

`POST /api/admin/auth/login` 只接受已存在、状态为 `active` 的管理员。请求须来自允许的来源并携带 `X-Requested-With: frame-space`。此入口不会注册新用户或升级角色。`GET /api/admin/me` 返回当前 Session、发放限制和 `mcpEnabled`。退出复用 `POST /api/auth/logout`。

[管理路由](../backend/internal/server/admin.go)检查当前 Session 的 `users.role`，写操作还须通过来源和 CSRF 校验。管理员仍受个人画布和素材所有权限制。未登录返回 401，普通用户访问管理接口返回 403。AI 应用授权页管理当前账号的 [MCP 授权](mcp.md)，不提供管理员用户查询工具。

同一主机的不同端口可共享 Cookie，但 `BroadcastChannel` 通知只在同源页面生效。切换账号后，下一次 API 调用会根据 Session、CSRF 和 `X-Session-User` 检查旧页面的身份。详见[登录与鉴权](authentication.md)。

## 首个管理员初始化

确认数据库已备份、迁移 `007_admin.sql` 已应用后，在 `backend/` 核对 `DATABASE_URL` 所指环境并将下方占位值换成已有用户的 UUID。

```powershell
go run ./cmd/set-admin --user-id "已核对的用户UUID"
```

[set-admin](../backend/cmd/set-admin/main.go) 默认只读预览。确认显示的账号、角色及状态后，在同一命令末尾添加 `--apply` 才会授权。首次授权在事务内撤销旧会话，之后用原密码重新登录。已是管理员时重复执行不会再次撤销会话。不能根据未验证的邮箱直接提权。

## 用户与积分

| 接口 | 契约 |
| --- | --- |
| `GET /api/admin/users?q=&limit=20&offset=0` | 邮箱包含搜索或完整用户 ID 搜索，返回 `users,total,limit,offset`，含可用和冻结积分 |
| `GET /api/admin/users/:id/ledger?limit=20&offset=0` | 按流水 ID 倒序返回 `user,entries,hasMore`，含来源、操作者、原因及关联任务 |
| `POST /api/admin/users/:id/credits` | 输入 `points,reason,requestId`，首次和同参数重试都返回 200 及 `account,entry,replayed` |

用户和流水每页 1～100 条，偏移量 0～100000，搜索最长 254 个字符。单次可向启用账号发放 1～10000 整数积分，原因去除两端空白后须为 1～200 个字符。

[发放事务](../backend/internal/persistence/admin.go)复核管理员 → 锁定目标积分账户 → 核对唯一键 `admin-grant:<requestId>` → 增加可用余额并写入 `credit_ledger`。与生成冻结共用账户行锁。操作者、原因、发放流水和余额一起提交或回滚。相同请求编号和参数重试返回原流水及当前余额，换参数复用编号会冲突。

管理端把未确认的操作按管理员 ID 存入当前标签页的 `sessionStorage`。网络中断、刷新或重新登录后使用原编号核查和重试。关闭标签页或清除站点数据会丢失本地记录，此时先核对流水再决定是否发起新操作。

## 打赏审核与收款码

1. 管理员通过 `/api/admin/donation-payment-codes` 配置微信或支付宝收款码，支持更换图片、启用和停用。[迁移 012](../backend/internal/persistence/migrations/012_donation_payment_codes.sql)按渠道和金额档位设唯一约束，每个渠道最多一个自定义金额码。
2. 登录用户从首页打赏入口调用 `POST /api/donations/draft`，取得可用收款码和个人草稿。每个用户最多一张草稿，付款后向 `POST /api/donations/:id/submit` 提交渠道、金额、凭证与版本。`draft` 或 `needs_info` 可转为 `pending`。
3. 管理员从 `GET /api/admin/donations` 查询申请，核对凭证和实际收款后，通过 `POST /api/admin/donations/:id/review` 发放积分（`credited`）、要求补充（`needs_info`）或驳回（`rejected`）。后两种须提供原因。系统没有支付回调自动到账流程。
4. [审核事务](../backend/internal/persistence/donations.go)锁定申请并核对版本。确认入账时记录实收金额、交易号、发放分数与流水 ID，在同一事务内用 `donation-grant:<申请ID>` 发放积分。[迁移 011](../backend/internal/persistence/migrations/011_donations.sql)限制同一渠道和交易号只能入账一次。

凭证和收款码以二进制保存在 PostgreSQL，支持 PNG/JPEG，单图上限 5 MiB。用户只能查看自己的凭证，管理员通过受保护的审核接口查阅。数据库备份也含这些图片。当前 [Nginx 模板](../deploy/nginx/studio.example.conf)的通用请求体上限为 2 MiB，部署时需单独核对打赏上传路径及 multipart 表单开销，否则可能提前返回 413。

## 相关边界

公开[提示词库](prompt-library.md)的管理写入走 `/api/admin/prompts`，图片保存在 OSS。登录和手动积分发放的历史验收不涵盖打赏审核、真实收款、提示词库 OSS 或当前线上配置。上线与回退见[部署指南](deployment.md)。
