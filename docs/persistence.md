# PostgreSQL 与画布保存

## 本机启动

[根目录说明](../README.md)列出 Docker 和已有 PostgreSQL 的接入步骤。Windows 环境也可使用 [WSL 启动脚本](../scripts/start-postgres-wsl.ps1)，前提是已安装 Ubuntu-24.04 和 PostgreSQL。Docker 与 WSL 勿同时占用 5432 端口。

```powershell
./scripts/start-postgres-wsl.ps1
```

脚本启动服务，在缺失时创建 `frame_space` 角色、`frame_space` 业务库及 `frame_space_test` 测试库。根目录 `.env.local` 使用脚本约定的本地密码格式，已有自定义数据库时手动配置连接。脚本只在 `backend/.env.local` 缺少非空 `DATABASE_URL` 时补写连接。集成测试需另设指向独立测试库的 `TEST_DATABASE_URL`。

WSL 保持进程记录在 `.data/postgres-wsl-keeper.pid`。需要停止本地数据库时，先停后端并确认其他项目未使用该服务，再运行 `wsl -d Ubuntu-24.04 -u root --exec /usr/sbin/service postgresql stop`。确认进程身份后可结束对应的保持进程，避免关闭整个 WSL 环境。

[后端](../backend/README.md)启动时执行嵌入的[版本化迁移](../backend/internal/persistence/migrations)，数据库不可达或迁移失败会阻止启动。`schema_migrations` 登记已应用版本。部署前核对目标数据库和备份，程序回退不会撤销迁移。

## 数据如何分工

| 表或关系 | 职责 |
| --- | --- |
| `users → canvases` | `owner_user_id` 确定画布归属。`canvases` 保存名称、版本号、更新时间和 JSONB 快照 |
| `canvases → assets` | Object Key 为主键，记录节点、来源、大小和媒体参数。文件字节在 OSS |
| `canvases → generation_tasks` | 每个任务保存输入、素材绑定、供应商状态、结果、错误和积分状态。任务 ID 防重，部分唯一索引限制同一节点只有一个活动任务 |
| `credit_accounts`、`credit_ledger` | 两表分别通过 `user_id` 关联用户。每个账号最多一条余额记录，可有多条变动流水，见[测试积分](test-credits.md) |

`canvases.snapshot` 包含节点位置、草稿、模型参数、素材和文本引用、视口。`node_id` 指向快照内的逻辑节点，没有单独节点表。最多 300 个节点，缩放范围为 0.25～20。含[文本节点](text-node.md)的快照使用 `formatVersion: 1`，保存时禁止格式降级，避免旧页面丢弃新字段。

浏览器临时 URL 和 Vue Flow 运行状态不会写入快照。任务与素材记录独立保存，更新草稿不会覆盖生成历史。[删除节点](node-deletion.md)更新的是画布快照，已有任务、素材登记和 OSS 文件仍保留。

## 保存与恢复流程

1. 首页通过 `GET /api/canvases?limit=24&offset=0` 读取本人画布，按最近修改倒序排列。`POST /api/canvases` 接收 `{id,title?}`，同一用户复用 UUID 可幂等创建。名称最多 80 个字符，缺省为“未命名画布”。
2. 打开 `?canvas=<UUID>`，[前端会话](../frontend/src/canvas/useCanvasSession.ts)先请求 `GET /api/persistence/config` 和 `GET /api/canvases/:id`，恢复快照、最新素材、最新任务及最近成功结果。较新的临时结果不会继承旧图的素材键。`?temporary=<UUID>` 是单独的内存画布，离开后内容不保留。
3. 编辑停止 600 毫秒后，前端自动串行发送待确认快照。当前后端声明 `canvasSaveTransport=websocket`，前端通过 `/api/canvases/:id/ws` 发送 `save` 消息，含请求 ID、CSRF 和 `{version,snapshot}`。旧后端未声明该能力时使用 `PUT /api/canvases/:id`，连接失败不会自动切换协议。保存载荷上限为 2 MiB。
4. [WebSocket 处理器](../backend/internal/server/canvas_socket.go)检查请求来源，每次写入复核 Session、账号和 CSRF。[数据库保存逻辑](../backend/internal/persistence/auth.go)同时匹配所有者、当前版本和格式版本，成功后版本加一。前端收到匹配的 `saved` 回执后再发送后续修改，正常保存时不显示提示，保存失败或版本冲突时单独提醒。

断线后前端保留未确认内容，延迟 1 秒起重试，最长间隔 30 秒。如果回执丢失，只有数据库恰为原版本加一且快照完全相同时才确认成功。其他页面或 [MCP](mcp.md) 抢先写入不同内容会引发版本冲突，此时保留当前草稿，不要直接刷新。WebSocket 用于确认保存，不会推送其他客户端的编辑或生成结果。

部署时先确保 [Nginx](../deploy/nginx/studio.example.conf) 支持该路径的 WebSocket 升级，再启用声明该能力的后端。开发环境使用 [Vite 代理](../frontend/vite.config.ts)。保存画布无法代替[素材上传](object-storage.md)，未上传的本地文件在刷新后需要重新选择。

## 生成任务与一致性

网页保存并确认报价后提交任务。后端检查归属、参数与引用，固定任务输入，在同一事务中冻结积分、写入任务和流水。重复提交相同 ID 和输入可取回原任务，改用不同输入会冲突。Nano 批量图片由[父任务](../backend/internal/persistence/image_batch.go)统一冻结和提交，子任务承接结果转存，缺失或异常结果需核查。

[执行器](../backend/internal/persistence/worker.go)持有当前 schema 的独占执行锁。队列从 PostgreSQL 领取工作，关闭浏览器不会取消已受理任务。前端约每 2 秒通过 `GET /api/canvases/:id/tasks?latest=true` 轮询，单任务用 `GET /api/tasks/:id` 核查，历史记录通过 `?limit=20&offset=0` 分页。

- `queued` 可继续排队，`preparing` 尚未提交模型，重启可回到队列。
- 视频和 APIMart 图片在 `submitting` 阶段中断时，结果未知，转为 `interrupted` 并保留积分待核查。**禁止自动重新提交生成。**
- `running` 的异步任务可凭已有供应商任务 ID 继续查询。方舟同步图片在此阶段中断时需核查。
- `saving` 只恢复转存。视频 `storage_failed` 可单独重试保存。图片 `succeeded` 仍需检查 `result.asset` 和 `storageError`，临时地址可能失效。

详见[任务队列](generation-queue.md)和[引用生成](reference-generation.md)。数据库事务能保证任务终态、积分和资源登记一致，无法撤销已经发生的供应商调用或 OSS 写入。
