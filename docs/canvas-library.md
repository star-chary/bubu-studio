# 首页与独立画布

[App.vue](../frontend/src/App.vue) 按地址和登录状态选择页面。[HomeShell.vue](../frontend/src/views/HomeShell.vue) 提供首页、公开[提示词库](./prompt-library.md)、关于、MCP 连接和打赏入口。访客点击“新建画布”先登录，登录后回到首页，需再次主动新建。通过 `/?canvas=<UUID>` 打开指定画布时，登录后继续原地址。

## 列表、新建和恢复

- [HomePage.vue](../frontend/src/views/HomePage.vue) 仅在登录后读取持久化配置和个人画布。列表按更新时间、ID 倒序，每次请求 24 张。卡片最多预览前 36 个节点的位置和类型，不返回提示词、素材地址或任务输入。
- 打开命名框时生成 UUID，确认后才调用 `POST /api/canvases`。名称去掉首尾空白，留空使用“未命名画布”，后端上限 80 个 Unicode 码点。同一表单重试沿用 UUID，数据库主键防重复，后端复核归属后返回原画布。
- 打开卡片调用 `GET /api/canvases/:id`。后端用登录账号检查归属，返回快照、素材和任务。前端恢复节点、视口和草稿，并继续轮询未完成任务。加载失败时保留错误，用户可以重试或返回首页。
- 登录后若配置明确返回持久化未启用，首页提供 `/?temporary=<UUID>`。临时画布只在当前页面保留数据。

## 编辑和离开

[CanvasPage.vue](../frontend/src/views/CanvasPage.vue) 支持平移、缩放和单节点拖动。空白处右键或触屏长按约半秒可上传、添加节点或粘贴。提前抬手、移动超过 10 像素或多指操作会取消长按。画布内的创作助手目前只保留本页输入和消息，支持最小化，尚无对话回复。

普通画布通过[画布保存机制](./persistence.md)串行写入快照。点击“首页”会等待保存，失败或版本冲突时停留在原页。生成请求提交期间需等待，已入队任务可在离开后继续执行。未上传文件和临时画布内容可能随离开丢失，离开前会提示确认。

节点操作见[复制](./node-copy.md)、[删除](./node-deletion.md)、[对齐](./node-alignment.md)和[素材工具](./node-media-tools.md)。浏览器用例在 `frontend/tests/` 的 `canvas-library.spec.ts`、`canvas-touch.spec.ts` 和 `canvas-assistant.spec.ts`。
