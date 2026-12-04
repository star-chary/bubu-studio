# Bubu Studio · 视频创作工具

基于画布的 AI 图片与视频创作网站。通过节点组织素材、编写提示词、连接参考关系，并追踪生成任务与结果。

本仓库统一管理 Vue 画布前端、BuBu-后台管理、Go 后端、数据库迁移、部署模板和项目文档。正式入口为 [Bubu Studio](https://studio.kaichi.icu/)。

## 已实现的功能

- 多画布：命名创建、历史列表、自动／手动保存和刷新恢复。
- 节点删除：节点右键“删除”或选中后按 Delete，自动清理关联引用并保存；见 [节点删除](docs/node-deletion.md)。
- 媒体素材：上传图片、视频和音频，在画布中预览、播放及引用。
- 图片生成：支持方舟与 APIMart 已开放的图片模型、文生图及模型支持的图片参考；多张图片按独立任务生成。
- 视频生成：支持方舟与 APIMart 已开放的视频模型，根据模型选择文生、全能参考或图生模式。
- 提示词引用：通过 `@` 插入素材，引用关系同步为画布连线。
- 提示词优化：在图片和视频节点中改写已有提示词，保留素材标签。后端通过 APIMart 调用文本模型。
- 画布 MCP：普通用户完成 OAuth 授权后，AI 应用可读取和创建画布，配置图片和视频节点，用 `@` 标签引用素材，并直接提交生成、查询结果。需要询价时可单独调用报价工具。详见 [画布 MCP](docs/mcp.md)。
- 持久化任务：排队、并发控制、状态查询和部分中断恢复。
- 账号与权限：邮箱密码登录／自动注册、私有画布、Session 和 CSRF 校验。
- 测试积分：新账号自动获赠 200 分。网页手动生成时展示报价，MCP 直接生成时由后端计算当前价格。任务提交时冻结积分，交付后结算，明确失败时退回。
- BuBu-后台管理：管理员登录、用户搜索与分页、测试积分发放和操作流水；已发布到正式站点 `/admin/`，见 [管理端说明](docs/admin.md)。

当前没有支付或充值功能。新注册账号一次性获得 200 测试积分；既有账号重新登录不会重复获赠，也不会因本次更新自动补发。注册赠分已随 `20261008T042639Z` 发布到正式 HTTPS 站点；功能实现不代表所有模型均已完成真实付费验收，具体范围见 [验证边界](#验证边界)。

### 首页助手原型

首页悬浮球可以打开聊天面板，体验示例对话、切换会话、选择模型和输入消息。模型选项用于演示，发送的消息仅保存在当前页面内存，刷新页面会恢复示例。画布节点的提示词优化和 MCP 生成有各自的后端接口。

## 系统流程

```text
用户在 Vue 画布上上传素材、编辑提示词、点击生成
  ↓ HTTP /api 请求
Go / Gin：会话鉴权、归属检查、参数校验与计费
  ↓
PostgreSQL：保存画布、素材登记、任务状态、积分账户与流水
  ↓ 后台任务执行器
火山方舟或 APIMart：图片／视频生成
  ↓
阿里云 OSS：保存上传素材和生成结果
  ↓
后端更新任务和积分，前端轮询并展示结果
```

浏览器通过后端访问私有素材和生成服务；Ark、OSS、数据库凭据只由后端读取。正式部署由 Nginx 同源提供前端页面和 API 代理。

AI 应用从同源 `/mcp` 连接并完成普通用户授权，再按画布版本写入节点和参考关系。生成复用同一套任务、积分和素材保存流程。网页已打开的画布需要重新打开后才会看到 MCP 写入。

管理端为独立前端项目，正式入口是现有 HTTPS 域名下的 `/admin/`，无需新增 DNS 记录或证书。页面通过同源 `/api/admin/*` 请求线上 Go 后端，读取和修改线上 PostgreSQL；管理员发放的积分会直接进入该用户的线上账户与流水，画布下次读取余额即可看到。本地开发默认连接本地后端，两套数据不会自动同步。

首次使用新邮箱登录时，后端在同一 PostgreSQL 事务中创建用户、200 分账户、唯一赠送流水和首个会话。事务成功后，前端根据登录状态自动读取该用户的积分余额；赠送不由浏览器计算或写入。

## 技术栈与目录

| 位置 | 内容 |
| --- | --- |
| `frontend/` | Vue 3、TypeScript、Vite、Vue Flow，新增组件采用 Tailwind CSS 和 shadcn-vue；浏览器测试使用 Playwright |
| `admin/` | BuBu-后台管理，独立 Vue / TypeScript / Vite 项目，正式访问路径 `/admin/` |
| `backend/` | Go 1.26、Gin、pgx；包含 SQL 迁移与后台任务 |
| `compose.yaml` | 本地 PostgreSQL 16 的 Docker 配置 |
| `deploy/` | Nginx 示例与 systemd 服务模板 |
| `docs/` | 功能流程、接口、数据模型与验证记录 |
| `design/` | 早期 Figma 原型资料，不等同于已实现功能 |
| `scripts/` | 本机数据库启动与测试素材生成辅助脚本 |

历史代码、数据库名和服务模板仍使用 `frame-space` / `frame_space` 标识；仓库名称不要求同步重命名这些运行标识。

## 本地运行

需要 Node.js 20.19+（20 系列）或 22.12+、npm、Go 1.26+、PostgreSQL 16。上传音视频时还需要 FFmpeg 中的 `ffprobe`。真实生成需要所选供应商的 API Key 和 OSS 配置。

### 1. 获取代码并准备配置

```bash
git clone git@github.com:star-chary/bubu-studio.git
cd bubu-studio
```

将 `backend/.env.example` 复制为 `backend/.env.local`，填写自己的配置。已有 `.env.local` 时不要覆盖。

| 后端配置 | 用途 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 连接；登录与业务接口必需 |
| `ARK_API_KEY` | 方舟模型访问凭据 |
| `APIMART_API_KEY` | APIMart 模型及画布提示词优化的访问凭据 |
| `MCP_PUBLIC_URL` | MCP 对外地址，例如 `https://studio.example.com/mcp`，其来源须在 `APP_ORIGINS` 内 |
| `OSS_ENABLED` | 配好 OSS 后设为 `true` |
| `OSS_REGION`、`OSS_BUCKET` | 对象存储地域与桶 |
| `OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET` | 后端 OSS 访问凭据 |
| `OSS_SESSION_TOKEN` | 使用 STS 临时凭据时填写 |
| `FFPROBE_PATH` | 可选；未配置时从 PATH 查找 `ffprobe` |
| `APP_ORIGINS` | 允许访问的前端来源；模板包含画布 5173 和管理端 5176 的本地地址 |
| `AUTH_COOKIE_SECURE` | 本地 HTTP 为 `false`，正式 HTTPS 必须为 `true` |

完整变量与默认值见 [后端配置模板](backend/.env.example)。任何真实密钥都不要放进前端或 `VITE_*` 变量。

### 2. 准备 PostgreSQL

可以连接已有 PostgreSQL，或使用仓库中的 Docker 配置：先把根目录 `.env.example` 复制为 `.env.local`，填写一个自己的强密码，再运行：

```bash
docker compose --env-file .env.local up -d postgres
```

然后在 `backend/.env.local` 中设置连接串，密码与根目录一致：

```dotenv
DATABASE_URL=postgres://frame_space:YOUR_PASSWORD@127.0.0.1:5432/frame_space?sslmode=disable
```

`YOUR_PASSWORD` 是占位符；如果密码含 URL 特殊字符，需要进行 URL 编码。`sslmode=disable` 仅适用于本机开发连接。

Windows + 已安装 PostgreSQL 16 的 Ubuntu-24.04 WSL 也可使用 `scripts/start-postgres-wsl.ps1`。该脚本有固定的 WSL 发行版和数据库命名约定，不能直接用于所有机器；不要与 Docker 同时占用 5432 端口。WSL 流程已有历史验证，Docker 配置尚未在本轮启动验收，详见 [持久化说明](docs/persistence.md)。

### 3. 启动后端

在仓库根目录打开终端：

```bash
cd backend
go mod download
go run ./cmd/server
```

后端默认监听 `127.0.0.1:8080`，从当前后端目录加载 `.env.local`，已有进程环境变量优先。连接数据库后自动运行版本化迁移。

健康检查为 `http://127.0.0.1:8080/health`。它只证明 HTTP 服务响应，不能代替数据库、OSS 和生成模型的业务验证。

### 4. 启动前端

另开终端，从仓库根目录运行：

```bash
cd frontend
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173`。前端通过 Vite 将 `/api` 代理到本机后端。Windows PowerShell 若拦截 `npm.ps1`，可使用 `npm.cmd`。

注册／登录后创建画布。新账号会显示 200 测试积分；真实生成还需后端正确配置模型和存储服务，并满足所选任务的积分报价。

### 5. 启动 BuBu-后台管理

在仓库根目录另开终端：

```bash
cd admin
npm ci
npm run dev
```

打开 `http://127.0.0.1:5176/admin/`。与画布共用 Go 后端、数据库和 Session；需要先通过服务器端工具按用户 ID 授权管理员，管理入口不会注册账号或自行提升权限。初始化、API、幂等发放和验收边界见 [管理端说明](docs/admin.md)。

### 6. 本地测试积分

新注册账号无需运行发放命令。以下工具只用于处理功能上线前创建、当时未获注册赠分的旧账号；仅在自己的开发数据库恰好有一位用户时，可在 `backend/` 中预览：

```bash
go run ./cmd/grant-test-credits
```

确认连接的是自己的开发数据库后，加 `--apply` 为符合条件的旧账号幂等发放 200 测试积分。已获注册赠分的新账号会被工具拒绝；该工具不提供支付充值，也不支持多用户任意发放。详见 [测试积分](docs/test-credits.md)。

## 验证

在 `frontend/` 中运行：

```bash
npm run build
npm run test:e2e -- --workers=4
```

浏览器测试默认使用本机 Google Chrome；也可安装 Playwright Chromium 后通过 `PLAYWRIGHT_CHANNEL=chromium` 选择。浏览器测试使用模拟业务接口，不证明供应商账户、费用或真实生成结果。

在 `backend/` 中运行：

```bash
go test ./...
go vet ./...
go build ./...
```

部分集成测试只有设置 `TEST_DATABASE_URL` 才会运行。必须使用独立测试数据库，不能指向本机业务库或生产库。

### 验证边界

- 2026-10-10 节点删除随 `20261010T100525Z` 发布：类型检查、构建、本地及正式 HTTPS 前端产物的删除专项回归均通过（各 13/13），未运行其他功能回归。正式资源摘要匹配，后端保持运行；线上交互使用模拟业务接口，没有写入生产数据或调用模型、OSS。操作、保存及任务保留边界见 [节点删除](docs/node-deletion.md)。
- 2026-10-09 图片参数随 `20261009T074301Z` 发布：数据库备份已检查，前端与后端产物已核对。正式 HTTPS 的真实 Chrome 验证模型对应分辨率、四张总报价、参数保存／刷新恢复、非法参数拒绝及手机弹层布局，临时账号和画布已清理。独立批量任务在本地模拟供应商回归中验证，未新增真实付费生成；详见 [图片生成](docs/image-generation.md)。
- 2026-10-08 管理端随 `20261008T055817Z` 发布：数据库备份已检查，迁移 007 已应用，指定的现有线上账号已授权。正式 HTTPS 的真实 Chrome 验收通过管理员登录、用户查询、1 分测试发放、同编号重试不重复入账、流水审计、画布余额读取、Session Cookie、CSRF、权限拒绝及退出；临时账号与测试积分记录已精确清理，既有用户余额未修改。桌面和手机页面已检查，未调用付费模型或 OSS。
- 2026-10-08 注册赠分已通过本地隔离 PostgreSQL 的 Go 测试及真实 Chrome → Vite → Gin → 隔离 schema 验收：两个新账号各得 200 分且各有一笔赠送流水，同账号重新登录不重复发放。发布 `20261008T042639Z` 已完成备份和正式 HTTPS 注册验收：新账号获得 200 分及一条赠送流水，Chrome 重登不重复；临时验收账号已精确清理。本次未调用真实付费模型。
- 邮箱尚未验证；用户选择暂不设置每日新账号总量上限，当前也没有平台预算熔断。更换邮箱或 IP 批量注册可领取多份测试积分，现有单进程限流不能彻底阻止。
- 画布、登录与资源归属、持久化任务、测试积分已有分阶段本地或独立数据库验证，详情见各功能文档。
- 历史记录包含真实图片、视频生成和 OSS 转存验收；新增视频模型尚有账户授权与真实付费生成待验证项，见 [视频模型](docs/video-models.md)。
- 上传完整大文件、慢网、长期运行、备份恢复等需要独立验收。
- 本仓库不携带数据库内容、用户素材、真实配置或云服务访问额度。

## 配置与提交边界

`.gitignore` 排除真实环境配置、私钥、数据与备份、登录会话、日志、依赖和构建输出。仓库保留配置模板、源码、数据库迁移、依赖锁文件及自行生成的测试素材。

提交前检查 `git status` 和暂存区差异；不要使用 `git add -f` 强制添加真实配置。已被 Git 跟踪的文件不会因为增加忽略规则而自动移出历史。密钥如果泄漏，应先撤销／轮换，再清理历史。

## 文档入口

- [项目地图](PROJECT_MAP.md)
- [后端启动与接口](backend/README.md)
- [BuBu-后台管理](docs/admin.md)
- [登录与鉴权](docs/authentication.md)
- [画布与持久化](docs/persistence.md)
- [对象存储](docs/object-storage.md)
- [素材引用与生成](docs/reference-generation.md)
- [画布 MCP 接入与工具说明](docs/mcp.md)
- [任务队列](docs/generation-queue.md)
- [部署指南](docs/deployment.md)
- [开发过程与历史验证记录](docs/development-notes.md)
