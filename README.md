# Bubu Studio

[Bubu Studio](https://studio.kaichi.icu/) 是基于节点画布的 AI 图片与视频创作工具。用户可以上传素材、添加文本、用 `@` 引用节点、优化提示词并生成媒体。查找功能实现与专题文档请看 [项目地图](PROJECT_MAP.md)。

## 画布操作

- **选择和整理**　桌面默认使用选择工具。拖动空白处框选，按住 Shift 追加选择。选中多个节点后可批量移动、对齐、等间距排列或一键整理。
- **分组**　按 Ctrl / Cmd + G 创建分组。点击组内空白处或组标题打开操作栏，可从两排共 10 个色块中选色。拖动标题移动整组，双击标题改名。解组保留节点和引用，素材与文本可以跨组引用。
- **平移和缩放**　按住空格拖动或用鼠标中键平移，滚轮缩放。选择工具下，触控板双指滑动平移，捏合或张开缩放。左下角[画布缩览](docs/canvas-groups.md)支持拖动视口框和滚轮缩放。
- **自动保存**　普通画布停止编辑 600 毫秒后自动保存，返回首页时等待保存完成。顶部不显示保存按钮或日常保存状态。遇到[版本冲突](docs/persistence.md)时请保留当前页面和草稿，避免直接刷新。临时画布仅在当前页面有效。

## 系统如何运行

- **编辑画布**　`frontend/` 是 Vue 3 + Vue Flow 应用。登录后通过 HTTP 读取私有画布，按版本通过 WebSocket 保存快照。PostgreSQL 保存画布、素材登记和任务历史，上传素材与生成文件存入 OSS。
- **生成媒体**　网页或经 OAuth 授权的 [MCP 客户端](docs/mcp.md) 提交请求。`backend/` 的 Go / Gin 服务校验归属、参数和价格，在同一事务中创建任务并冻结积分。后台执行器从 PostgreSQL 领取任务，调用方舟或 APIMart，转存结果并更新任务和积分。网页轮询任务状态。
- **生成异常**　APIMart 每个图像或视频生成任务最多提交一次。结果不明时保留待核查积分，不能自动重新提交。重新查询或转存与新建生成任务分开处理。
- **积分与管理**　新账号一次性获赠 200 测试积分。用户可提交打赏凭证，管理员在独立的 [管理端](docs/admin.md) 人工核对后发放积分。管理端还提供用户、收款码和提示词库管理。
- **创作助手**　画布中的助手目前只在页面内保存消息，尚未接入模型回复。节点里的提示词优化有独立后端接口，保留引用，优化后可撤销。

## 本地运行

需要 Node.js `^20.19.0 || >=22.12.0`、npm、Go 1.26+ 和 PostgreSQL 16。音视频探测需要 FFmpeg 的 `ffprobe`。以下命令从仓库根目录开始，各服务分别在独立终端运行。Windows PowerShell 若拦截 `npm.ps1`，可用 `npm.cmd`。

### 1. 准备数据库和后端配置

复制 [后端模板](backend/.env.example) 为 `backend/.env.local`。已有文件请保留，按需补充缺少的变量。已有 PostgreSQL 可直接设置 `DATABASE_URL`。若使用 [Docker Compose](compose.yaml)，另将根目录 `.env.example` 复制为 `.env.local`，填写密码后启动数据库。

```bash
docker compose --env-file .env.local up -d postgres
```

在 `backend/.env.local` 使用对应的本地连接串。将占位符替换成同一密码，特殊字符需做 URL 编码。以下连接仅适用于本机开发。

```dotenv
DATABASE_URL=postgres://frame_space:YOUR_PASSWORD@127.0.0.1:5432/frame_space?sslmode=disable
```

Windows 也可使用 [WSL 脚本](scripts/start-postgres-wsl.ps1)，需匹配脚本的 Ubuntu 版本和数据库约定。避免多个实例同时占用 5432。历史运行标识 `frame-space` 和 `frame_space` 仍在使用。

### 2. 启动后端

```bash
cd backend
go mod download
go run ./cmd/server
```

服务默认监听 `127.0.0.1:8080`。进程环境变量优先于 `backend/.env.local`，连接数据库后会自动执行迁移并启动任务执行器。启动前核对数据库指向。`/health` 仅检查 HTTP 响应。

上传和持久化生成结果需要 [OSS 配置](docs/object-storage.md)。按需配置 `ARK_API_KEY`、`APIMART_API_KEY` 和 `MCP_PUBLIC_URL`，详见 [后端说明](backend/README.md)。密钥只放在后端，勿写入 `VITE_*`、前端构建或 Git。

### 3. 启动网页

```bash
cd frontend
npm ci
npm run dev
```

打开 [本地画布](http://127.0.0.1:5173/)。管理端按需另开终端。

```bash
cd admin
npm ci
npm run dev
```

[本地管理端](http://127.0.0.1:5176/admin/) 需要已授权的管理员账号，初始化见 [管理端说明](docs/admin.md)。两个 Vite 项目默认代理到同一个本地后端，可通过 `API_PROXY_TARGET` 改变目标。测试前核对目标环境。

## 验证和部署

在 `frontend/` 或 `admin/` 中运行相应前端检查。

```bash
npm run build
npm run test:e2e
```

在 `backend/` 中运行后端检查。数据库集成测试需要单独的 `TEST_DATABASE_URL`，仅使用隔离测试库。

```bash
go test ./...
go vet ./...
go build ./...
```

Playwright 默认使用本机 Chrome，可用 `PLAYWRIGHT_CHANNEL=chromium` 选择已安装的 Chromium。浏览器模拟接口和本地测试不能证明真实生成、供应商计费或 OSS 转存成功。发布、回退和线上验收见 [部署指南](docs/deployment.md)。
