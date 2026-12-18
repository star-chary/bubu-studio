# 邮箱登录与私有画布

网页共用服务端 Session。普通登录同时承担注册，管理员登录只接受已授权账号。[MCP](mcp.md) 使用独立的 OAuth 访问令牌和刷新机制。

## 登录与注册

1. `POST /api/auth/login` 接收 `{email,password}`。[Gin 登录入口](../backend/internal/server/auth.go)检查请求来源、`X-Requested-With: frame-space`、请求大小和频率。
2. [账号规则](../backend/internal/identity/credentials.go)将邮箱转为小写，保留点号和 `+` 别名。密码为 6～20 个 Unicode 码点，保留首尾空白，拒绝全空白。已有账号用 Argon2id 哈希核对密码和启用状态，失败不会覆盖旧密码。
3. [登录事务](../backend/internal/persistence/auth.go)为新邮箱写入 `users`、200 分的 `credit_accounts`、唯一的 `credit_ledger` 注册赠分流水和首个 `user_sessions` 会话。任一写入失败均回滚。并发注册由邮箱唯一约束裁决，落后的请求须重新核对已有账号密码。重登不会再次赠分，也不会为历史账号自动补发。
4. 成功后设置 Cookie，返回 `{user:{id,email,role},csrfToken,expiresAt}`。前端按登录用户读取 `GET /api/credits`，不会在浏览器执行赠分。

邮箱只作登录标识，尚未验证归属，输错未注册邮箱也可能新建账号。目前没有找回密码或修改密码入口。登录限流在单个 Go 进程内执行，每 15 分钟每 IP 40 次、每邮箱 12 次，密码哈希并发上限 4。重启会清空计数。未设每日新账号总量上限或平台预算熔断，换邮箱和 IP 仍可能重复领取赠分。

## 会话与写入校验

- 网页凭证为 32 字节随机数，数据库保存其 SHA-256 摘要。Cookie 为 host-only、Path=/、HttpOnly、SameSite=Lax。本机 HTTP 使用 `frame_session`，正式 HTTPS 使用 Secure 的 `__Host-frame_session`。凭证不写入 localStorage 或 URL。
- `GET /api/auth/me` 恢复会话，`POST /api/auth/logout` 撤销当前会话并清除 Cookie。其他设备的独立会话不受影响。空闲期限为 24 小时，绝对期限为 7 天。通过校验的业务写请求可延长空闲期限，5 分钟内不重复写续期。任务轮询、资源读取和 `/me` 不续期。
- `APP_ORIGINS` 应配置浏览器实际访问的来源。默认允许本机 5173、5174、5176 端口。正式来源必须为 HTTPS 且 `AUTH_COOKIE_SECURE=true`。除登录外，受保护的 HTTP 写请求校验 Origin（缺失时看 Referer）和 `X-CSRF-Token`。[WebSocket 保存](../backend/internal/server/canvas_socket.go)在升级时检查来源，每次保存时复核会话和 CSRF。
- `X-Session-User` 只用于检测页面与当前身份是否一致。未登录返回 401，来源或 CSRF 校验失败返回 403，账号切换返回 409，登录服务缺数据库时返回 503。

## 资源归属

`canvases.owner_user_id` 指向 `users.id`。任务和素材通过 `canvas_id` 关联画布。后端按会话中的用户过滤画布，保存时同时校验所有者与版本。生成任务按原 ID 查询、幂等返回、参考素材读取和媒体 Range 请求也须检查归属。未登记资源或其他用户的私有资源返回 404。管理员受同样限制，另有[后台管理权限](admin.md)。

访客可访问首页、`GET /api/prompts` 和 `GET /api/prompt-images/:id`。[提示词库](prompt-library.md)只公开已登记的提示词图片。私有画布文件仍走 `/api/assets/content`，响应为 `private, no-store`。

## 前端恢复

[App.vue](../frontend/src/App.vue) 启动时恢复会话。访客进入首页可浏览公开内容，进入画布则先登录。服务故障时提供重试。已登录用户会话失效后，页面隐藏私有内容，停止保存和轮询。同源标签页通过 BroadcastChannel 接收账号变化。

画布页的草稿只在当前页面内存暂存，同一账号重登后可继续保存和查询，刷新或关闭会丢失未保存内容。退出不会取消已受理的后台任务，恢复登录不会自动重新提交生成。

## 验证与旧库迁移

常规登录回归见 [auth.spec.ts](../frontend/tests/auth.spec.ts)。[本地数据库验收脚本](../frontend/scripts/verify-live-auth.mjs)使用临时 schema，要求 `TEST_DATABASE_URL` 指向本机 `127.0.0.1` 的 `frame_space_test`，`AUTH_TEST_BACKEND_BIN` 指向新编译的后端程序。

迁移 `004_auth.sql` 遇到没有所有者的旧画布会拒绝执行。[旧库清理工具](../backend/cmd/reset-canvases/main.go)只适用于迁移前的旧库，日常启动无需调用。默认只读，`-apply` 会备份并删除旧记录，保留 OSS 原对象。已迁移的数据库会拒绝清理。
