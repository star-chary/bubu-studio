# Bubu 部署与回退

本页对应仓库模板。`studio.example.com` 是占位域名。部署前核对实际服务器、发布版本、数据库、Nginx 生效配置和备份。推送 Git 与发布服务是两个独立操作。

## 请求与目录

```text
浏览器或 MCP 客户端 → HTTPS / Nginx
  ├─ /          → frontend/dist
  ├─ /admin/    → admin/dist
  └─ /api/、/health、/mcp、/mcp/uploads、/oauth/、OAuth 元数据
      → Go / Gin（默认 127.0.0.1:8080）
          ├─ PostgreSQL — 账号、画布、任务、积分、打赏凭证与收款码、MCP 授权
          ├─ 方舟 / APIMart — 生成服务
          └─ OSS — 画布素材、生成结果与提示词库图片
```

| 模板中的位置 | 内容 |
| --- | --- |
| `/opt/frame-space/releases/<版本>/` | `frontend/` 和 `admin/` 放对应 dist 的内容，`backend/` 放 Linux 程序 `frame-space`、`set-admin` |
| `/opt/frame-space/current` | 指向生效版本的链接 |
| `/etc/frame-space/backend.env` | root 持有的后端环境文件，权限 `0600` |
| `/var/lib/frame-space/` | 服务用户可写的运行目录和 `.storage-tmp` |

## 首次配置与构建

1. 准备 PostgreSQL 16、数据库角色和库、Nginx、`ffprobe`、独立的 `frame-space` 系统用户和目录。[systemd 模板](../deploy/systemd/frame-space.service)依赖 `postgresql@16-main.service`，按实际安装方式调整。
2. 按[后端模板](../backend/.env.example)填写数据库、[OSS](object-storage.md) 和所需供应商配置。示例站点使用 `APP_ORIGINS=https://studio.example.com`、`AUTH_COOKIE_SECURE=true`、`TRUSTED_PROXIES=127.0.0.1`、`STORAGE_ENV=prod`。APIMart 可选专用[出站代理](apimart-egress.md)。
3. 分别在 `frontend/` 与 `admin/` 运行 `npm ci`、`npm run build`。在 `backend/` 构建与服务器架构匹配的程序。例如 Linux amd64 的 shell 可执行下列命令。

```bash
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o bin/frame-space ./cmd/server
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o bin/set-admin ./cmd/set-admin
```

4. 将产物放入独立发布目录并核对摘要。密钥、证书、数据库、日志和本地配置与发布包分开保管。安装服务单元和 Nginx 配置。修改服务单元后执行 `systemctl daemon-reload`，修改 Nginx 后先通过 `nginx -t` 再重载。
5. 核对数据库连接与备份后启动服务。启动自动执行[迁移](../backend/internal/persistence/migrations/)。首次管理员按[初始化步骤](admin.md#首个管理员初始化)核对现有账号 UUID 并授权，本地管理员权限不会同步到服务器。

## Nginx 核对项

- [站点模板](../deploy/nginx/studio.example.conf)需替换域名和证书路径，安装[代理片段](../deploy/nginx/frame-space-proxy.conf)与[上传限制片段](../deploy/nginx/frame-space-upload-size.conf)。同机代理覆写 `X-Forwarded-For`，后端仅信任该代理。
- `/api/canvases/:id/ws` 单独转发 HTTP/1.1 升级请求。验证握手、保存确认和断线重连后重读画布。普通 API 能访问仍可能存在 [WebSocket 配置问题](persistence.md)。
- 模板默认请求体上限 2 MiB。`/api/assets` 与 `/mcp/uploads` 放宽至 200 MiB 并关闭请求体缓冲，提示词库图片上传为 20 MiB。实际可用大小还受应用校验影响。
- **打赏上传存在模板差异。** Go 允许单张 5 MiB 凭证或收款码，模板对这几条路由仍限 2 MiB。部署时单独核对 `POST /api/donations/:id/submit`、`POST /api/admin/donation-payment-codes`、`PUT /api/admin/donation-payment-codes/:id/qr`，前两条还需预留 multipart 开销。超限时代理可能先返回 413。
- 启用 [MCP](mcp.md) 时设置 `MCP_PUBLIC_URL=https://studio.example.com/mcp`，来源包含在 `APP_ORIGINS`。保留公开 Host，核对上传、OAuth 及元数据路由，避免在访问日志中记录授权 URL。

## 发布与回退

1. 记录现用版本和摘要，检查相关测试与构建。涉及后端、迁移或写入规则时，检查活动生成任务和待核查积分，备份 PostgreSQL 并验证备份可读。数据库备份含打赏凭证。完整恢复能力另做演练。
2. 后端升级先停止旧服务，再次核对任务，切换 `current` 后启动。执行器使用数据库级锁，同库启动第二个后端会冲突。仅前端更新可复用并核对原后端和管理端产物，切换后核对进程和摘要。
3. 检查日志、运行程序、HTML 和静态资源摘要。Nginx 重载异步生效，短时重试并核对实际页面。携带上一版 ETag 和修改时间请求画布入口，排除文件时间戳与长度碰撞造成的错误 304。
4. 故障回退前停止新服务，确认旧程序兼容已执行的迁移，再切回旧版本。切换程序不会撤销数据库变更。已有供应商任务 ID 的异步任务按状态继续查询，提交结果不明时保留待核查，禁止自动重发。
5. 如跨越 `010_mcp_refresh.sql` 回退到不检查授权撤销的旧程序，先停服，在同一事务撤销带 `grant_id` 的访问令牌及相应授权，再切换。保留新增表，相关客户端重新授权。

## 验收与维护

- `/health` 仅验证 HTTP 响应。按变更范围验证登录、Cookie、Session 失效、CSRF、资源隔离、画布保存与刷新、素材完整读取和 Range。
- 真实生成会消耗供应商额度。分别记录模拟回归、数据库集成、生产只读检查、付费生成、账单和 OSS 转存结果。历史成功不能证明当前版本或其他模型可用。
- 维护备份周期、恢复演练、日志轮转和证书续期。环境文件修改后重启后端，证书更新后校验并重载 Nginx。

## 历史记录

旧版逐次发布记录保存在 Git，包括发布号、回退经过和当时的验收范围。以下命令在含对应提交的仓库中运行，读取清理前的快照。

```bash
git show 3486acd:docs/deployment.md
git show 3486acd:docs/development-notes.md
git show 3486acd:PROJECT_MAP.md
git ls-tree --name-only 3486acd:frontend/scripts
```

旧的手工验收脚本依赖匿名画布或免积分生成，部分脚本即使在恢复模式下也可能新建付费任务。查阅旧逻辑用 `git show 3486acd:frontend/scripts/<文件名>`。核查已有任务时按原 ID 查询，避免运行旧脚本。

查具体功能可用 `git log --oneline -- docs/对应文件.md`，再用 `git show <提交>:docs/对应文件.md`。历史发布号不代表当前线上版本。
