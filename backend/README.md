# Bubu Studio 后端

在 `backend/` 运行 Go 1.26+。请先按[项目说明](../README.md)准备 PostgreSQL 和 [.env.example](.env.example) 对应的本地配置。已有 `.env.local` 时保留原文件，进程环境变量优先。密钥只放后端，修改后重启。

```powershell
go mod download
go run ./cmd/server
```

服务监听 `127.0.0.1:8080`。更改 `PORT` 时，同步调整前端与管理端的 `API_PROXY_TARGET`。访问 <http://127.0.0.1:8080/health> 只能确认 HTTP 正常响应。

[启动入口](cmd/server/main.go)在配置 `DATABASE_URL` 后连接 PostgreSQL、执行嵌入的[迁移](internal/persistence/migrations)，取得当前 schema 的后台任务执行锁，再开始监听。连接、迁移或取锁失败会退出。留空时登录和私有业务接口返回 503。请勿让开发进程连接生产库。

## 业务入口

| 场景 | 代码及说明 |
| --- | --- |
| 网页请求 | [Gin 路由](internal/server/router.go) → [会话与来源校验](internal/server/auth.go) → 接口处理函数 → `internal/persistence`。详见[登录与鉴权](../docs/authentication.md) |
| 画布与媒体 | [快照保存与恢复](../docs/persistence.md)使用 PostgreSQL，文件由 [storage](internal/storage) 写入 [OSS](../docs/object-storage.md)。音视频依赖 `ffprobe` |
| 图片和视频 | [方舟](internal/ark)使用 `ARK_API_KEY`，[APIMart](internal/apimart) 使用 `APIMART_API_KEY`。可选本机代理见 [APIMart 出口](../docs/apimart-egress.md) |
| 提示词 | [在线优化](internal/server/prompt_optimization.go)通过 APIMart 调用文本模型。[公开提示词库](../docs/prompt-library.md)有独立的内容和图片接口 |
| MCP | [普通用户授权与工具](../docs/mcp.md)由 `MCP_PUBLIC_URL` 启用，使用独立 OAuth 令牌 |
| 管理 | [管理端](../docs/admin.md)负责用户、积分发放、打赏审核、收款码和提示词管理。初始化入口为 [set-admin](cmd/set-admin/main.go) |

## 生成任务

网页先保存节点，调用 `POST /api/credits/quote`，将返回的分数和价格版本连同 `taskId` 提交给 `POST /api/images/generations` 或 `POST /api/videos/generations`。MCP 直接生成时由后端核价。任务创建与积分冻结在同一事务内完成。客户端通过 `GET /api/tasks/:id` 查询异步结果。

余额不足返回 402，报价变化、任务 ID 输入冲突或节点已有活动任务返回 409。提交响应丢失先按原 ID 查询。**每个 APIMart 生成任务最多向供应商提交一次**，结果不明保留待核查状态，禁止自动重发。已有供应商任务 ID 时可继续查询，已取得结果时可单独处理转存。结算条件见[测试积分](../docs/test-credits.md)，恢复机制见[任务队列](../docs/generation-queue.md)。

## 检查与构建

```powershell
go test ./...
go vet ./...
go build ./...
```

数据库集成用例需要单独设置 `TEST_DATABASE_URL`，仅使用独立测试库。未设置时部分测试跳过。模拟上游测试不能验证真实生成、供应商账单或 OSS。发布和回退见[部署指南](../docs/deployment.md)。
