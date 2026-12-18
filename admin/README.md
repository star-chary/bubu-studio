# BuBu 后台管理

独立 Vue 3 / TypeScript / Vite 前端。用户和积分、提示词、打赏审核及收款码共用 Go 服务和 PostgreSQL。权限、管理员初始化、发放防重与打赏流程见[管理端说明](../docs/admin.md)。

## 开发

按[根目录说明](../README.md)启动数据库和后端，在 `admin/` 运行以下命令。

```powershell
npm.cmd ci
npm.cmd run dev
```

打开 <http://127.0.0.1:5176/admin/>，用已授权的管理员账号登录。开发代理默认指向 `http://127.0.0.1:8080`，可用 `API_PROXY_TARGET` 调整。后端 `APP_ORIGINS` 需包含实际访问来源。

## 构建与验证

```powershell
npm.cmd run build
npm.cmd run test:e2e
```

`admin/dist/` 按 `/admin/` 基址构建。正式站点通过同源 `/api/admin/*` 操作线上数据，本地库与线上库的角色、用户和余额相互独立。见[部署指南](../docs/deployment.md)。

[Playwright 用例](tests)使用模拟 API。[真实数据库验收脚本](scripts/verify-live-admin.mjs)用 Chrome、WSL Ubuntu-24.04 的 `psql` 及 8082、5177、5178 端口，需要本机 `frame_space_test` 的 `TEST_DATABASE_URL`、新编译的 `ADMIN_TEST_BACKEND_BIN` 和 `ADMIN_TEST_INIT_BIN`。脚本创建并清理临时 schema，检查管理员登录、授权与发放流程，报告写入被忽略的 `artifacts/`。打赏、线上付款核验和真实 OSS 需单独验证。
