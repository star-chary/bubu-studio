# 项目地图

2026-11-14 上传素材节点替换已随 `20261113T173859Z` 发布：图片、视频和音频节点可选同类型文件，保留原节点、连线与提示词标签；生成节点无此入口。沿用素材上传、OSS 和画布存储，未新增数据表或接口。发布前隔离源码构建及 59 项模拟浏览器回归通过；发布前及停止服务后活动任务为 0，待核查任务发布前后均为 5。未验证真实 OSS 或线上真实画布。见 [上传素材节点替换](./docs/media-replacement.md)。

2026-11-12 普通用户 MCP 自动续期已随 `20261112T135647Z` 发布：首次授权后的绝对期限为三个自然月，访问令牌最多一小时；支持刷新的客户端每次续期轮换刷新令牌，重放撤销对应授权。迁移 `010_mcp_refresh.sql` 新增授权与令牌摘要记录，并保留旧访问令牌兼容。隔离 PostgreSQL Go 全包测试、`go vet`、SDK 自动刷新和真实浏览器本地授权／续期／撤销验证通过；线上进程摘要、迁移、OAuth 元数据、匿名拒绝及无效刷新拒绝通过，未使用线上普通用户进行续期验收，未调用真实模型。见 [画布 MCP](./docs/mcp.md)。

2026-11-12 MCP `create_canvas` 随 `20261112T085736Z` 发布：普通用户授权后可创建自己的空画布，返回名称、ID、版本和地址；复用现有画布表与 `canvases:write`，按固定 ID 重试不覆盖现有内容，无新表或迁移。隔离 PostgreSQL Go 全包测试、`go vet`、构建和 Chrome → Vite → Go → 隔离数据库的创建、重试、跨用户拒绝及首页打开验证通过。线上运行程序摘要、健康接口、授权元数据和匿名拒绝检查通过；未用线上普通用户调用 `tools/list` 或创建真实画布，也未调用真实模型。见 [画布 MCP](./docs/mcp.md)。

2026-11-12 节点复制已随 `20261111T173919Z` 发布（功能提交 `937c40d`）：节点菜单提供只复制节点或保留原参考关系两种方式，画布空白处粘贴；上传与生成素材使用独立节点归属，已保存素材通过 OSS 同桶复制并支持失败恢复。复用既有画布快照和素材表，无新表或迁移。本地隔离数据库和对象存储模拟测试、隔离发布源码 28 项画布回归、线上实际页面 9 项模拟交互通过；未进行线上真实 OSS 复制验收。实现与验证边界见 [节点复制](./docs/node-copy.md)。

2026-11-11 Seedream 5.5 图片生成已随 `20261111T101845Z` 发布：图片节点新增 `seedream-5-5`，支持文生图和最多 10 张参考图生成，选择 1K / 1.5K / 2K 与比例，每次请求生成一张；不开放图层拆分。按上游公开价格将每张参考图从第一张开始计入固定积分报价，复用现有任务、素材与积分流程，无新增表或迁移。隔离数据库 Go 全包测试、`go vet`、构建、本地 36 项回归，以及线上页面 17 项模拟操作和 4 项本地模型契约检查通过；未验证真实付费出图或真实 OSS 转存。详见 [APIMart 图片生成](./docs/apimart-image-generation.md)。

2026-11-11 前台产品名称统一为 Bubu：首页、登录页、画布入口、浏览器标签和 OAuth 授权页使用同一名称与 SVG 标识 `frontend/public/favicon.svg`。标识使用错落交织的双画面和闪光造型，采用黑白灰配色；OAuth 页面仅允许加载同源图片。桌面及窄屏显示、相关浏览器回归和授权页策略测试通过；本地改动尚未发布线上。

2026-11-12 普通用户画布 MCP 和首页连接入口已随 `20261111T160133Z` 发布。远程 `/mcp` 通过普通用户 OAuth 授权提供画布列表、读取画布、创建节点、模型清单、配置节点、生成报价、提交生成、查询任务共八个工具；旧授权需重新授权，管理台用户查询接口保留。节点写入既有快照，报价和提交复用现有任务与积分，无新增数据库表。隔离 PostgreSQL 后端全包测试、vet、构建及正式页面模拟交互通过；线上 MCP 授权元数据和匿名拒绝正常，尚未完成线上普通用户 OAuth 和真实付费生成验收。本机 Codex 已完成普通用户授权、八个工具发现及只读调用。打开中的画布不会自动同步。见 [画布 MCP](./docs/mcp.md)。

2026-11-10 Muse Video 已随 `20261110T055953Z` 发布：视频节点接入 `muse-video-ext` 的文生和最多 9 张参考图生成，输出约 10 秒、720p，有声且不显示声音勾选框。平台按每次 6 测试积分报价，参考图合计不超过 11 MiB；复用现有视频任务、OSS 和积分流程，无新增表或迁移。隔离数据库 Go 全包测试、`go vet`、构建、本地 36 项视频与模型回归以及线上实际页面的 30 项模型专项通过（业务接口为模拟）；线上模型列表可读取，未验证真实付费生成或真实 OSS 转存。详见 [Muse Video 视频生成](./docs/apimart-muse-video.md)。

2026-11-10 Nano Banana 2.1 图片模型已发布 `20261109T192342Z`：图片节点可选 1、2、4 张；单张使用 `gemini-nano-banana-2.1-ext`，2 / 4 张使用 `gemini-nano-banana-2.1` 一次提交。每张图片各有画布节点和素材记录，多图共用一个上游任务和一次积分冻结；结果不全、提交状态不明或转存异常时保留待核查状态，不自动重发。复用现有任务、素材和积分表，无新增迁移；官方版固定积分只根据输出图片 Token 估算，实际供应商账单可能不同。隔离数据库 Go 全包测试、`go vet`、前端构建、本地 42 项及线上实际页面的 19 项模型回归通过（业务接口为模拟）；生产数据库备份读取与导出检查通过，5 条待核查任务数量不变；未验证真实付费出图或 OSS 转存。详见 [APIMart 图片生成](./docs/apimart-image-generation.md) 和 [固定积分](./docs/apimart-fixed-credits.md)。

2026-11-10 Muse Image 已发布 `20261109T182052Z`：图片节点新增 APIMart `muse-image-ext`，支持文生图、最多 9 张参考图和自动或固定比例；参考图总大小不超过 11 MiB。沿用现有任务、素材和积分链路，无新增表或迁移；按公开黄金价快照报价为每张 2 测试积分。隔离数据库 Go 全包测试、`go vet`、前端构建和本地／线上实际前端的模型模拟验收通过。数据库备份经读取与导出检查，5 条待核查任务数量未变；未进行真实付费出图或账单核对。详见 [APIMart 图片生成](./docs/apimart-image-generation.md)。

2026-11-08 提示词库（本地实现，尚未上线）：首页新增「首页 / 提示词」导航，提示词与关联图片可公开搜索、滑动、查看大图及复制；管理端供管理员新增、编辑、上传多图和删除。后端新增独立内容、图片关联和对象清理记录，公开图片不复用私人画布的授权接口。图片放在现有 OSS 的独立目录；失败的对象删除留待后续管理操作重试。生产发布需同步数据库迁移并合并 Nginx 上传规则。接口、限制和验证边界见 [提示词库](./docs/prompt-library.md)。

2026-11-08 前端发布 `20261108T070227Z`（代码 `f15dd83`）：视频模型列表隐藏火山方舟选项，原有方舟视频模型定义、参数、历史节点和后端生成链路保留；方舟图片选项不变。复用线上后端与管理端，未重启后端；本地构建及 40 项浏览器模拟测试通过，线上页面使用模拟接口验证视频与图片模型列表、历史参数回显，没有发起付费生成。详见 [固定模型与基础参数](./docs/apimart-model-catalog.md)。

2026-11-07 发布 `20261107T154138Z`（代码 `e207bd8`）：APIMart Seedance 2.5 新任务增加 720p、1080p 输出，并保留 480p 默认值；同时按黄金价估算补充普通生成及参考视频档位的固定积分报价，价格版本更新为 `apimart-2026-11-07-v3`。切换模型时仍保留兼容的已有参数；历史任务保留原报价。隔离数据库后端全包测试、`go vet`、前端构建和 28 项模型／视频浏览器模拟测试通过；线上页面用模拟业务接口验证三档画质与新档位报价请求，未提交真实付费生成。详细规则见 [参考视频接入](./docs/apimart-video-reference.md)。

2026-10-30 发布 `20261030T130851Z`（代码 `a2e1efc`）：APIMart Seedance 2.0 / 2.0 Fast / 2.5 支持视频参考，2.5 新任务限定 480p；Kling 2.6 / 3.0 Motion Control 支持人物图及动作视频。沿用素材、任务和积分链路，报价使用供应商黄金价快照，其中 Seedance 2.5 上游按 Token 结算，实际费用可能与固定报价不同。隔离数据库、模拟供应商和浏览器回归通过；发布未执行真实付费生成，含真人人脸素材的 APIMart 素材库审核未接入。实现和限制见 [参考视频接入](./docs/apimart-video-reference.md)，发布记录见 [部署指南](./docs/deployment.md)。

2026-10-28 发布 `20261028T062150Z`（代码 `97912ee`）：图片／视频模型列表去掉供应商标题；APIMart 新任务接入固定积分报价、后端核价及冻结／结算，菜单保留 6 个图片、20 个视频型号。发布前备份数据库并检查活动任务，更新前后端，复用管理端配置；无新增表或迁移。前台 163 项、管理端 8 项本地浏览器回归与隔离 PostgreSQL 后端测试通过；正式 HTTPS 实际前端产物的 25 项图片／视频专项通过，业务接口使用模拟数据。未进行真实付费生成或上游账单核对，详见 [APIMart 固定积分](./docs/apimart-fixed-credits.md) 和 [部署指南](./docs/deployment.md)。

2026-10-27 中转站图片生成（当时本地阶段）：图片节点接入固定清单中的 APIMart 型号，文生图和支持参考的图生图复用现有画布、任务队列、OSS 与结果回填；多张按独立节点和任务提交，Midjourney 显示四宫格。当时不使用平台积分，未新增数据库表；当前积分与模型范围以上述最新发布为准。Go 测试含独立 PostgreSQL、供应商模拟与浏览器模拟；该阶段未执行真实付费出图或真实 OSS 转存。详见 [APIMart 图片生成](./docs/apimart-image-generation.md)。

2026-10-26 中转站视频接入扩展（当时本地阶段）：前后端共用静态 `video_models.json`，22个通用视频型号按文档支持文生、普通图片参考或单图起始画面。统一功能菜单三项，不支持置灰；切换保留兼容功能，素材不齐只限制生成。图生显式保存 `firstFrameId`，任务固定原生参数和素材角色；复用现有队列、OSS转存、原节点回填和恢复，当时不参与平台积分；当前范围以上述最新发布为准。当时三个专用工作流不进入新选择菜单。22个代表性真实任务均成功转存、播放和刷新恢复；FLUX 3 Video观察超时后继续其他型号，续查原任务最终成功，Seedance 2.0的总耗时也已记录。51项浏览器回归、Go/真实测试库、vet和构建通过。型号与真实调用记录见 [中转站视频接入](./docs/apimart-video-models.md)。

2026-10-25 固定模型与基础参数：前端使用 `staticModelCatalog.ts` 维护 APIMart 16 个图片选项、25 个视频选项，界面统一放在 APIMart 一组、条目仅显示型号名称；MJ 固定 v8.2、v8.1、v7、Niji 7，Grok Imagine Video 1.5 纳入常用。参数仅开放比例、清晰度、视频时长、生成音频、生成数量，移除更多设置；按供应商原字段与文档约束显示，旧草稿高级字段完整保留。移除后端动态目录同步 / Schema 处理 / 缓存 / 目录路由，以及前端目录请求与 IndexedDB 缓存；模型界面不依赖目录网络请求。已接通 APIMart Seedance 2.5 文生与图片参考视频生成，复用原有任务队列、视频转存和节点回填；供应商固定在任务输入中，其余 APIMart 型号仍隔离。该链路暂不参与平台积分。真实两条 720P / 5秒视频的生成、播放与刷新恢复通过，无新数据库表或迁移。见 [APIMart 视频生成](./docs/apimart-video-generation.md)。见 [固定模型与基础参数](./docs/apimart-model-catalog.md)。

2026-10-18 用户查询 MCP（已随后端和管理端 `20261018T111607Z` 发布）：远程 `/mcp` 提供只读 `list_users`，与管理台共用管理员用户查询入口。新增 OAuth 授权码 + S256 PKCE、浏览器授权确认及撤销页面，008 迁移仅新增应用与凭证哈希两张授权表；访问令牌 1 小时到期，未实现刷新令牌。Go / 隔离 PostgreSQL、官方 SDK、管理端构建与浏览器回归通过；正式 HTTPS 的真实 Chrome 已验证登录回跳、取消零签发、授权兑换、工具发现 / 查询与原接口结果一致，以及撤销后旧令牌立即失效。发布前备份已校验，临时验收账号、注册积分及授权记录已清理，无付费模型或 OSS 调用；具体第三方 AI 应用尚未接入验收。见 [用户查询 MCP](./docs/mcp.md)。

2026-10-16 节点对齐（已随 `20261016T094543Z` 发布，功能提交 `3e4cac7`）：拖动媒体节点时，按素材展示框的边缘和中心显示参考线并吸附，排除标题、工具框和提示词输入框。按屏幕距离统一缩放后的吸附手感，沿用现有坐标自动保存；无后端接口或数据库变更。本地与正式 HTTPS 实际前端产物均通过 14 项对齐专项与 4 项相关拖动 / 播放 / 引用回归，类型检查和生产构建通过；业务接口与媒体使用模拟数据及本地样本，未写入生产。发布复用最新后端及管理端，后端进程和摘要不变，保留上一版供回退。见 [节点展示框吸附对齐](./docs/node-alignment.md)。

2026-10-16 视频错误分类（已随后端 `20261015T165824Z` 发布）：创建拒绝与异步失败按人像 / 内容 / 版权审核、参数、素材读取、模型权限、账号及限流原因分别提示，提交阶段按真实请求布局显示参考序号，保留脱敏诊断。新拒绝分类仍按原事务退回积分；不确定提交继续待核查且不自动重发。无新表或迁移，前端沿用现有任务错误展示。隔离 PostgreSQL 的 Go 全包测试、vet、Linux 构建、备份及线上运行产物 / HTTPS 检查通过，未追加付费生成。见 [视频生成错误分类](./docs/video-errors.md)。

2026-10-13 节点素材工具（已随 `20261012T161952Z` 发布，功能提交 `0c6c79e`）：任意媒体节点选中后显示上方“下载 / 放大”，支持下载原文件和页面全屏预览；空节点禁用按钮。输入框保留原有展示条件，上传节点不显示；生成节点输入框始终在节点下方，允许底部裁切。工具、提示词和预览各自维护页面状态，不新增后端接口或数据库变更。本地与正式 HTTPS 实际前端产物均通过 8/8 项相关浏览器回归，类型检查、构建和敏感信息扫描通过；使用本地样本和模拟接口，未调用付费模型或写入生产业务数据。发布复用后端和管理端，后端进程不变，保留上一版用于回退。实现与边界见 [节点素材工具](./docs/node-media-tools.md)。

2026-10-11 预览恢复（已随 `20261010T161923Z` 发布，功能提交 `4ba1fcc`）：图片、视频读取超过 30 秒只提示加载较慢，保留原请求；慢加载与失败状态新增“重新加载预览”，仅重新读取已有素材。旧预览迟到事件不影响重试后的结果，重试次数不写入画布。本地与线上实际前端产物均通过 10/10 项针对性浏览器回归，类型检查及构建通过；接口使用模拟数据，未写入生产业务数据或调用方舟／OSS。发布复用后端与管理端，后端进程不变，保留上一版用于回退。实现与验证边界见 [素材预览等待与重试](./docs/media-preview.md)。

2026-10-10 节点删除（已随 `20261010T100525Z` 发布，功能提交 `facfdd2`）：节点右键菜单复用现有画布菜单，支持“删除”和选中后按 Delete；点击节点保留画布焦点，输入区和参考选择期间保护删除键。移除节点后清理上传、预览及关联引用，通过现有快照自动保存；已提交任务与云端素材保留。本地与正式 HTTPS 前端产物均通过 13/13 删除专项浏览器回归，类型检查及构建通过，未运行其他功能回归。线上回归使用模拟业务接口，没有写入生产数据；发布复用后端与管理端，后端进程编号不变，保留上一版用于回退。实现、数据流和验收边界见 [节点删除](./docs/node-deletion.md)。

2026-10-09 图片参数更新（已随 `20261009T074301Z` 发布）：图片节点增加分辨率／比例／1、2、4 张弹层；Lite 显示 2K／3K／4K，Pro 显示 1K／1.5K／2K。设置按节点保存，后端按模型校验并映射到实际尺寸；批量保存额外节点后提交独立单图任务，每张独立结算，失败停止后续提交。Pro 低分辨率报价已更新，总积分随张数变化；无新表、迁移或第三方服务。独立 PostgreSQL 的 Go 全包测试、vet 与前端构建通过；99 项浏览器用例已完成验证（旧按钮数量断言更新后复测通过）。发布前完成数据库备份；正式 HTTPS 的真实 Chrome 已验证模型参数切换、总报价、保存刷新恢复、服务端非法参数拒绝和手机布局，临时账号与画布已清理。批量生成由本地模拟供应商验证，本次未调用付费模型。实现与验收边界见 [图片生成](./docs/image-generation.md)。

2026-10-08 BuBu-后台管理：根目录 `admin/` 与 `frontend/`、`backend/` 并列。已实现管理员登录、用户查询／分页、测试积分发放与审计流水；新增角色／审计字段迁移 007 和服务器端初始化工具。Go／PostgreSQL、vet、前后端构建、管理端 6/6 与画布登录／积分 18/18 浏览器回归通过，真实隔离数据库链路验证重复提交仅发一次、画布读取新余额。已随 `20261008T055817Z` 发布到正式站点 `/admin/`，完成数据库备份、迁移和线上管理员初始化；正式 HTTPS 的真实浏览器已验证登录、用户查询、发放防重、审计、画布余额与权限，临时账号及测试积分已清理。未调用 Ark／OSS。见 [管理端说明](./docs/admin.md)。

2026-10-08 注册赠分更新：新账号创建时，在用户与首个 Session 的同一 PostgreSQL 事务中写入 200 测试积分账户和唯一 `grant` 流水；已有账号登录不重复赠送，旧账号不自动补发，充值仍未开放。未新增表或迁移。独立 PostgreSQL 的 Go 全包测试、vet、前端构建及 18/18 项登录／积分浏览器回归通过；真实 Chrome → Vite → Gin → 隔离 schema 验证两个新账号各得 200 分且重登不重复，未调用方舟或 OSS。发布 `20261008T042639Z` 已生成备份并完成正式 HTTPS 注册赠分验收：新账号 200 分及一条流水，Chrome 重登不重复，临时账号已精确清理；未调用生成模型。邮箱未验证，用户选择暂不设置每日新账号总量上限，当前也没有平台预算熔断；换邮箱或 IP 批量领取积分的风险仍存在。详见 [登录与鉴权](./docs/authentication.md) 和 [测试积分](./docs/test-credits.md)。

2026-10-07 部署验证记录：正式 HTTPS 登录／会话、画布保存、CSRF、PNG 上传／读取／Range、匿名拒绝及退出失效已通过接口验收；密码 6～20 字符边界经过真实接口与浏览器验证。本轮未调用付费模型。公开仓库提供 [部署指南](./docs/deployment.md) 和示例配置，具体服务器资料及发布记录保留在本地。

2026-10-07 视频模型更新：视频节点支持 Seedance 2.5、2.0、2.0 fast、2.0 mini，提供文生视频／全能参考两种输入。模型、时长、参考素材规则、积分报价与后端方舟请求随选择变化；首版只开放 480p／720p。画布快照新增可选 `videoModel`／`videoMode` 字段，旧画布按 2.5／全能参考读取；无新表或迁移。隔离 PostgreSQL 的 Go 全包测试、vet、前端构建及 89/89 浏览器模拟接口回归通过，未调用真实方舟。实现与验收边界见 [视频模型与文生视频](./docs/video-models.md)。

2026-10-06 公开首页更新：访客根路径只显示品牌、登录和创建入口，不读取个人画布与积分；创建意图在登录后进入命名弹窗，确认后才写数据库。画布深链仍要求登录，后端私有 API 鉴权不变。前端构建和 84 项模拟接口浏览器回归通过；详见 [首页与独立画布](./docs/canvas-library.md)。

2026-10-06 测试积分更新：006 迁移新增账户和流水，生成任务保存报价快照；后端按登录用户报价，事务内冻结余额并创建任务，成功保存后结算、明确失败退回、不确定结果保留冻结待核查。前端显示报价与余额并拦截余额不足。独立测试库 Go／HTTP、前端构建及完整浏览器回归 81/81 通过；浏览器测试使用模拟接口。主库备份已验证，唯一用户已发放 200 分并核对可用 200、冻结 0；未真实调用供应商。详见 [测试积分](./docs/test-credits.md)。

2026-10-05 队列更新：已接入 PostgreSQL 持久化等待与并行领取，默认视频并发 3、图片并发 1、转存并发 2。同节点防重复和已提交任务恢复保留。入口：`backend/internal/persistence/queue.go`、005 迁移、前端 `generationStatus.ts`；机制与验证见 [生成队列](./docs/generation-queue.md)。

2026-10-05：邮箱密码登录／自动注册、服务端 Session、CSRF 与资源所有权已实现并验证。核心入口与契约见 [登录与鉴权](./docs/authentication.md)。旧主库 9 张画布及关联记录已显式清空；OSS 原文件保留且不再提供应用访问。

2026-10-04：视频提示词参数 UI 已优化，模型 / 模式菜单、比例 / 画质 / 时长弹层、空参考置灰及音频兼容通过 27 项相关浏览器用例与前端构建。没有新增生成模式或后端契约，见 [视频提示词参数 UI](./docs/video-prompt-controls.md)。

2026-10-04：已完成首页、新建 / 历史画布入口、独立编辑会话和保存后返回。前后端构建、58 项原回归 + 7 项专项、Go / PostgreSQL 测试及真实双画布验收通过。旧画布保留，无模型调用。见 [首页与独立画布](./docs/canvas-library.md)。

2026-10-03：OSS 上传诊断修复完成。明确连接超时、有限连接重试和脱敏错误分类；Go / PostgreSQL 测试、vet、5 项存储浏览器回归及真实 PNG / MP4 上传与读取校验通过。未新增表或调用模型，详见 [上传失败排查与恢复](./docs/object-storage.md#上传失败排查与恢复)。

2026-10-03：第二阶段已接入提示词标签到模型输入的转换、不可变素材快照、Seedance 2.5 视频任务和只重试保存。前端构建、57 项浏览器回归、Go / PostgreSQL 集成测试及 vet 通过；真实 Lite 引用图片、4 秒 / 480p 有声视频生成和 OSS 转存、刷新播放均已验收。当前实现与真实验收状态见 [引用生成第二阶段](./docs/reference-generation.md)。

2026-10-02 历史阶段记录：完成提示词 `@` 素材引用第一阶段：图片／视频菜单、已引用列表、稳定 ID 标签、参考同步、保存与刷新恢复。含新标签的生成输入暂不提交；普通图片生成保留，视频生成仍未实现。新增片段沿用画布 JSONB，不新增表。55 项浏览器回归、Go 测试（含真实 PostgreSQL）和真实画布恢复验收通过，无模型调用。详见 [提示词引用](./docs/prompt-mentions.md)。

2026-09-24 基线：已接 PostgreSQL，支持画布自动 / 手动保存、刷新恢复、后台图片任务和任务历史。真实数据库集成测试、浏览器实机保存 / 失败追踪及 40 项浏览器回归通过；该阶段未新增付费模型调用。此前 Lite 图生图与 OSS 转存已真实验证，Pro 图生图仍为模拟验证。

2026-10-02 历史阶段记录：第三步素材与引用能力已完成。新增 WAV/MP3、服务端媒体参数、视频节点三类引用与校验提示；40 项原回归及 8 项专项、Go 测试（含真实 PostgreSQL）、vet、前端构建通过，真实 OSS 上传 / Range / 刷新播放与引用恢复通过。未新增数据库表，未调用付费模型；视频生成接口仍为待实现设计。详见 [第三步记录](./docs/media-references.md)。

| 位置 | 职责 / 状态 |
| --- | --- |
| `admin/`、`docs/admin.md` | BuBu-后台管理独立前端、接口／数据模型、初始化、运行与本地验收边界 |
| `backend/internal/server/admin.go`、`persistence/admin.go` | 管理员权限、用户搜索与分页、带审计的事务发放和请求幂等 |
| `backend/internal/persistence/migrations/007_admin.sql`、`backend/cmd/set-admin/` | 用户角色、账本审计字段；按明确用户 ID 初始化管理员并撤销旧会话 |
| `docs/mcp.md`、`backend/internal/server/mcp*.go` | 普通用户画布、模型与生成任务工具，OAuth 授权及验证边界 |
| `backend/internal/persistence/mcp_oauth.go`、`canvas_nodes.go`、`migrations/008_mcp_oauth.sql` | 应用与凭证哈希存储、单次兑换 / 撤销事务、画布节点事务与版本保护 |
| `frontend/tests/mcp-return.spec.ts`、`frontend/scripts/verify-live-mcp.mjs` | 普通用户登录回跳保护，以及 Chrome → 隔离 PostgreSQL 的授权 / 节点创建 / 撤销验收 |
| `docs/deployment.md` | 通用部署目录、配置模板、服务与数据流、发布检查和证书维护 |
| `docs/development-notes.md` | 原 README 中的开发过程、交互细节和分阶段验证记录 |
| `deploy/nginx/studio.example.conf`、`frame-space-proxy.conf`、`frame-space-upload-size.conf` | 脱敏后的独立站点示例、同机反向代理和上传 200 MiB 配置；请求头边界已验证，完整 200 MiB 上传尚未验收 |
| `deploy/systemd/frame-space.service` | 已启用的专用用户 Go 常驻服务，使用独立环境配置和工作目录 |
| `backend/internal/server/proxy.go`、`proxy_test.go` | 可选可信代理 IP/CIDR 配置与客户端 IP 解析边界测试 |
| `docs/test-credits.md` | 测试积分定价、发放边界、账户／流水模型、生成结算状态、接口与验证 |
| `backend/internal/persistence/credits.go`、`migrations/006_test_credits.sql` | 按用户核价、注册赠分、积分账户与流水、原子冻结／结算、任务价格快照 |
| `backend/internal/server/credits.go`、`credits_test.go` | 余额／流水／报价接口，独立测试库 HTTP 零余额与用户隔离验证 |
| `frontend/src/api/credits.ts`、`components/NodePromptPanel.vue` | 读取余额、请求报价、生成前展示本次积分与不足提示 |
| `docs/authentication.md` | 邮箱自动注册／登录、Session、CSRF、所有权、旧数据重置与验收 |
| `backend/internal/identity/`、`persistence/auth.go`、`migrations/004_auth.sql` | 密码与随机凭证、用户／会话／赠分事务、邮箱唯一性、归属查询 |
| `backend/internal/server/auth.go`、`auth_test.go` | 会话中间件、来源／CSRF／限流、完整路由与数据库权限测试 |
| `frontend/src/auth/session.ts`、`views/LoginPage.vue`、`components/AccountControl.vue` | 登录状态、统一请求、自动注册入口、退出与跨标签页失效 |
| `frontend/tests/auth.spec.ts`、`scripts/verify-live-auth.mjs` | 模拟会话交互回归与真实隔离数据库端到端验收 |
| `backend/cmd/grant-test-credits/` | 仅用于单个旧账号的幂等手动补发预览／执行；已获注册赠分账号被拒绝 |
| `backend/cmd/reset-canvases/` | 显式旧画布清理工具，默认只读且拒绝重置已有用户数据 |
| `AGENTS.md` | AI 协作与工程解释约定 |
| `frontend/src/components/ImageGenerationControls.vue`、`frontend/src/models/imageModels.ts`、`frontend/tests/image-controls.spec.ts` | 随模型切换的图片参数、批量数量、节点独立保存及浏览器回归 |
| `backend/internal/ark/image_options.go`、`backend/internal/persistence/image_options_test.go` | 模型尺寸白名单、旧参数兼容、持久化任务传参与分辨率报价验证 |
| `frontend/src/components/VideoGenerationControls.vue`、`frontend/tests/video-controls.spec.ts` | 四款视频模型、文生视频／全能参考、参数弹层与交互回归 |
| `docs/video-models.md`、`docs/video-prompt-controls.md` | 当前视频模型能力、报价与数据流；控件历史阶段记录 |
| `docs/video-errors.md`、`backend/internal/ark/video_errors.go` | 视频错误分类、参考序号、脱敏诊断、异步失败和积分退回边界 |
| `docs/canvas-library.md`、`frontend/src/views/GuestHomePage.vue`、`HomePage.vue` | 公开首页、登录后个人画布库、命名新建、历史分页与布局预览 |
| `backend/internal/persistence/migrations/003_canvas_library.sql`、`canvas_library_test.go` | 名称、排序索引、旧数据迁移与跨画布隔离测试 |
| `frontend/tests/canvas-library.spec.ts`、`frontend/scripts/verify-live-canvas-library.mjs` | 7 项专项与真实双画布保存 / 切换 / 恢复验收 |
| `docs/reference-generation.md`、`backend/internal/ark/videos.go`、`persistence/video_worker.go` | 标签编译、视频接口、后台状态机与结果保存恢复 |
| `docs/prompt-mentions.md` | 提示词引用第一阶段的交互、数据结构、生成边界与验收 |
| `frontend/src/components/PromptEditor.vue`、`canvas/prompt.ts`、`canvas/promptDom.ts` | 图片／视频 `@` 菜单、结构化标签、纯文本粘贴、光标及撤销 |
| `backend/internal/persistence/prompt.go`、`prompt_test.go` | 引用草稿校验、数据库保存与新任务提交边界 |
| `README.md` | 启动命令、交互、状态流、验收结果与边界 |
| `backend/README.md` | 后端范围、启动、目录职责与构建说明 |
| `docs/image-generation.md` | 文生图 / 图生图、模型参数与批量独立任务、参考契约、签名机制及验证证据 |
| `docs/media-references.md` | 第三步已完成范围、素材数据流、校验职责、真实验收与学习重点 |
| `backend/internal/storage/probe.go`、`video_reference.go`、`probe_test.go` | 真实媒体参数探测、单文件参考条件及边界验证 |
| `frontend/src/canvas/videoReferences.ts`、`tests/audio-references.spec.ts`、`tests/video-reference-rules.spec.ts` | 全模态参考前置提示、音频交互和数量 / 时长边界 |
| `scripts/create-reference-fixtures.ps1`、`frontend/scripts/verify-live-media-references.mjs` | 自制测试素材及显式运行的真实数据库 / OSS / 刷新验收 |
| `docs/video-generation-contract.md` | 全模态参考视频请求、响应、输入快照、状态恢复和媒体规则；实现记录见 reference-generation.md |
| `docs/video-generation-acceptance.md` | 三类参考生成单条视频的最小验收规格、已有不合格样本及待执行断言；未做真实生成 |
| `docs/object-storage.md` | OSS 配置、目录 / 权限、上传 / 转存 / 预览契约、验证与持久化边界 |
| `docs/persistence.md` | PostgreSQL 数据模型、保存 / 恢复、任务状态机、幂等、并发、启动与验收 |
| `scripts/start-postgres-wsl.ps1`、`compose.yaml` | 当前本地 WSL 数据库启动，以及未实机验证的 Docker 备选 |
| `backend/internal/persistence/` | pgx 连接池、迁移、画布 / 资源 / 任务仓储、后台执行器与真实数据库测试 |
| `backend/internal/server/persistence.go`、`persistence_test.go` | 画布保存 / 恢复、任务查询 / 分页接口及真实 HTTP 集成测试 |
| `frontend/src/canvas/useCanvasSession.ts` | 画布 ID、恢复、串行自动保存、版本冲突、任务轮询和历史分页 |
| `frontend/src/api/persistence.ts`、`components/TaskHistory.vue` | 持久化 API、同任务 ID 的提交恢复、任务记录面板 |
| `docs/apimart-model-catalog.md`、`docs/apimart-parameter-sources.md` | 固定模型范围、基础参数来源、历史草稿兼容及生成隔离边界 |
| `frontend/src/models/modelCatalog.ts`、`models/staticModelCatalog.ts` | 草稿与参数纯函数、固定型号和本地基础参数，无运行时目录请求 |
| `frontend/src/components/ImageModelSelect.vue`、`CatalogParameterForm.vue` | 分组模型选择器（搜索 / 状态 / 下架提示）与按契约渲染的参数表单 |
| `frontend/tests/static-models.spec.ts` | 固定清单 / 基础参数 / MJ 版本 / 零目录请求 / 保存恢复 / 历史草稿回归 |
| `frontend/tests/persistence.spec.ts`、`scripts/verify-live-persistence.mjs` | 6 项模拟接口浏览器验收及真实 Go / PostgreSQL 保存与失败任务验收 |
| `backend/oss-policy.example.json` | 仅授权指定 Bucket 的项目开发目录读写，已限定 bubu2/frame-space/dev/* |
| `backend/internal/storage/keys.go`、`keys_test.go` | 对象路径分配与校验：环境、画布、来源、类型、节点、新资源 UUID |
| `backend/internal/storage/oss.go`、`oss_errors.go`、`oss_errors_test.go` | OSS SDK 适配、连接超时 / 有限重试、私有写入、Range 读取、错误分类及脱敏诊断 |
| `backend/internal/storage/store.go`、`media.go`、`download.go` | 文件内容 / 大小校验、D 盘临时文件、并发限制、结果下载转存及公网地址限制 |
| `backend/internal/storage/references.go`、`references_test.go` | 参考 Key 归属、格式 / 尺寸检查、有序临时读取地址与错误边界 |
| `backend/internal/server/references_test.go` | 图生图参数、模型数量上限、前置失败不调用模型及签名不透传 |
| `backend/internal/storage/store_test.go` | 模拟对象存储 / HTTP 验证写入、读取、参数、失败和安全边界 |
| `backend/internal/server/assets.go`、`assets_test.go` | 保存能力查询、二进制文件上传、私有预览与视频 Range 接口 |
| `backend/go.mod`、`go.sum` | Go 模块、Gin 依赖版本及校验记录 |
| `backend/cmd/server/main.go`、`.env.example` | 本地／环境配置读取、无密钥模板、可信代理校验、本机 HTTP 监听与 SIGTERM 关闭 |
| `backend/internal/server/router.go` | Gin 路由、通用日志 / 异常恢复、健康检查和文生图入口 |
| `backend/internal/server/images.go` | 文生图输入校验、并发限制、返回契约与错误处理 |
| `backend/internal/ark/models.go` | Lite / Pro 模型白名单、ID 与默认模型 |
| `backend/internal/ark/images.go` | 方舟鉴权、Lite / Pro 参数差异、HTTP 调用、超时和结果解析 |
| `backend/internal/{ark,server}/images_test.go` | 模拟供应商验证请求、错误、超时、校验与并发，不调用真实模型 |
| `frontend/package.json`、`package-lock.json` | 前端依赖、锁定版本及运行命令 |
| `frontend/src/main.ts` | 挂载 Vue 应用、加载全局样式与 Vue Flow 必需样式 |
| `frontend/src/App.vue` | 按 URL 显示首页或指定画布，完整页面导航隔离会话，不引入路由库 |
| `frontend/src/views/CanvasPage.vue` | 画布、点阵、固定界面、视口、菜单、文件选择器、当前编辑节点、参考选择事件分流及屏幕 / 画布坐标转换 |
| `frontend/src/components/CanvasToolbar.vue` | 缩放比例、缩放按钮、重置操作 |
| `frontend/src/components/CanvasContextMenu.vue` | 画布两层菜单与节点删除菜单、屏幕边缘定位和关闭；发出上传 / 创建 / 删除节点事件 |
| `frontend/tests/node-deletion.spec.ts`、`docs/node-deletion.md` | 节点删除专项回归、输入保护、关联清理、保存恢复及上传／生成迟到响应边界 |
| `frontend/src/components/MediaNode.vue` | 媒体预览、独立播放 / 进度控制、慢加载提示与重新加载、错误、参考候选状态与连线端点 |
| `frontend/src/canvas/nodeAlignment.ts`、`useNodeAlignment.ts`、`frontend/src/components/NodeAlignmentGuides.vue` | 展示框锚点匹配、拖动吸附 / 释放、参考线及临时状态清理 |
| `frontend/tests/node-alignment.spec.ts`、`docs/node-alignment.md` | 对齐专项回归、坐标与缩放机制、保存恢复和验收边界 |
| `frontend/src/components/NodeMediaToolbar.vue`、`MediaPreviewDialog.vue`、`frontend/src/canvas/mediaActions.ts` | 节点上方下载 / 放大工具、原素材下载、页面全屏预览与播放清理 |
| `frontend/tests/node-media-tools.spec.ts`、`docs/node-media-tools.md` | 素材工具专项回归、下载字节验证、上传 / 生成节点交互边界和数据流 |
| `frontend/src/components/NodePromptPanel.vue` | 提示词面板、参考 / 缩略图、文生图按钮 / 状态 / 错误、放大 / 恢复和焦点 |
| `frontend/src/components/ImageModelSelect.vue` | 两个模型的下拉列表、选中状态、键盘 / 焦点、边缘定位与关闭 |
| `frontend/src/models/imageModels.ts` | Lite / Pro 展示名称、模型 ID 类型与默认值 |
| `frontend/src/components/ReferenceSelectionBar.vue` | 蓝色参考选择提示、允许类型 / 操作反馈、返回节点和结束选择 |
| `frontend/src/canvas/media.ts` | 媒体节点和引用预览数据模型、文件类型识别和预览尺寸计算 |
| `frontend/src/canvas/useMediaNodes.ts` | 节点 / 导入 / 提示词和模型草稿、生成快照与节点绑定、图片回填、预览状态 / 重试和资源清理 |
| `frontend/src/api/images.ts` | 浏览器文生图 HTTP 请求和响应校验，不包含模型凭据 |
| `frontend/src/api/assets.ts` | 保存能力配置、二进制上传、资源响应校验 |
| `frontend/src/canvas/useNodeReferences.ts` | 选择模式、引用规则、ID 关系维护、缩略图 / 连线派生、失效引用清理 |
| `frontend/src/canvas/viewport.ts` | 初始偏移和比例、最小 / 最大缩放 |
| `frontend/src/style.css` | 深色画布、固定工具栏、响应式布局和焦点样式 |
| `frontend/vite.config.ts`、`tsconfig.json` | 本地开发、`/api` 后端代理与类型检查配置 |
| `frontend/playwright.config.ts`、`tests/canvas.spec.ts` | 真实浏览器交互验收，独立测试端口 5174 |
| `frontend/tests/media-nodes.spec.ts`、`tests/fixtures/` | 节点 / 文件选择 / 解码 / 播放 / 拖动验收及非用户媒体测试样本 |
| `frontend/tests/prompt-panel.spec.ts` | 提示词弹出、放大 / 恢复、独立草稿、交互互不干扰与窄屏验收 |
| `frontend/tests/references.spec.ts` | 引用类型约束、多选 / 去重 / 移除、节点间独立性、端点随视口移动、退出 / 焦点 / 窄屏及素材失效验收 |
| `frontend/tests/generation.spec.ts` | 模拟生成、重复点击 / 草稿 / 结果归属、失败、约束、网络异常和引用更新联动 |
| `frontend/tests/image-to-image.spec.ts` | 已存参考可用性、参考顺序 / 请求快照、单图回填及模型数量边界 |
| `frontend/tests/image-models.spec.ts` | 模型下拉选择、节点独立性、Esc 分层关闭、键盘和窄屏定位 |
| `frontend/tests/setup.ts`、`storage.spec.ts` | 普通测试云请求隔离、上传队列 / 重试、转存成功 / 失败展示 |
| `frontend/scripts/verify-live-storage.mjs` | 显式启用的真实图片 / 视频上传、内容校验和 Range 验收；2026-09-22 已通过 |
| `frontend/scripts/verify-live-image-to-image.mjs` | 显式启用的单次真实图生图、OSS 转存和节点展示验收 |
| `frontend/scripts/verify-live-generation.mjs` | 显式开启才执行的单次真实生成验证，证据写入被忽略的 `artifacts/` |
| `design/` | 原有 Figma 设计与导入包；其状态以 `design/figma-import/README.md` 为准 |

## 按任务读取

- 发布 / 服务器维护：`docs/deployment.md` → `deploy/nginx/` / `deploy/systemd/` → `backend/.env.example`；配置中的实际密钥不进入文档或发布前端。

- 改首页 / 新建 / 切换画布：`docs/canvas-library.md` → `HomePage.vue` / `App.vue` → `useCanvasSession.ts` / `CanvasPage.vue` → `backend/internal/server/persistence.go` / `persistence/store.go`。

- 视频生成设计与实现：先看 `docs/video-models.md`，再看 `frontend/src/models/videoModels.ts`、`frontend/src/canvas/useMediaNodes.ts`、`backend/internal/persistence/generation_input.go`、`credits.go`、`backend/internal/ark/videos.go`；历史 v1 契约与先前验收见 `docs/video-generation-contract.md`、`docs/reference-generation.md`。

- 改数据库 / 保存 / 任务：`docs/persistence.md` → `backend/internal/persistence/` → `backend/internal/server/persistence.go` / `images.go` → `frontend/src/canvas/useCanvasSession.ts` / `useMediaNodes.ts`。

- 改后端启动 / 路由：`backend/README.md` → `cmd/server/main.go` → `internal/server/router.go`（后两个路径相对于 `backend/`）。
- 改固定模型 / 基础参数：`docs/apimart-model-catalog.md` / `apimart-parameter-sources.md` → `frontend/src/models/staticModelCatalog.ts` / `modelCatalog.ts` → `ImageModelSelect.vue` / `CatalogParameterForm.vue` → `tests/static-models.spec.ts`。
- 改文生图 / 图生图链路：`docs/image-generation.md` → `NodePromptPanel.vue` → `useMediaNodes.ts` → `api/images.ts` → `backend/internal/server/images.go` → `backend/internal/ark/images.go`。
- 改可选模型：`frontend/src/models/imageModels.ts` 与 `backend/internal/ark/models.go` 同步维护；交互见 `ImageModelSelect.vue`，供应商参数适配见 `backend/internal/ark/images.go`。
- 改文件存储：`docs/object-storage.md` → `frontend/src/api/assets.ts` / `useMediaNodes.ts` → `backend/internal/server/assets.go` / `images.go` → `backend/internal/storage/`。
- 查模型配置 / 接口错误：`backend/README.md` → `.env.example` → `internal/ark/images.go`；不要输出实际 `.env.local` 凭据。
- 改平移 / 缩放行为：`CanvasPage.vue` → `viewport.ts` → `tests/canvas.spec.ts`。
- 改工具栏：`CanvasToolbar.vue` → `style.css`。
- 改右键菜单：`CanvasContextMenu.vue` → `CanvasPage.vue` → `tests/canvas.spec.ts`。
- 改节点删除：`docs/node-deletion.md` → `CanvasPage.vue` / `CanvasContextMenu.vue` → `useMediaNodes.ts` / `useNodeReferences.ts` / `useCanvasSession.ts` → `tests/node-deletion.spec.ts`。
- 改节点显示：`MediaNode.vue` → `media.ts` → `tests/media-nodes.spec.ts`。
- 改拖动吸附 / 对齐参考线：`docs/node-alignment.md` → `media.ts` / `nodeAlignment.ts` / `useNodeAlignment.ts` → `NodeAlignmentGuides.vue` / `CanvasPage.vue` → `tests/node-alignment.spec.ts`。
- 改预览慢加载 / 重试：`docs/media-preview.md` → `MediaNode.vue` / `useMediaNodes.ts` / `CanvasPage.vue` → `tests/preview-retry.spec.ts`。
- 改提示词输入面板：`NodePromptPanel.vue` → `CanvasPage.vue` → `useMediaNodes.ts` → `tests/prompt-panel.spec.ts`。
- 改参考规则 / 引用数据：`useNodeReferences.ts` → `media.ts` → `CanvasPage.vue` → `tests/references.spec.ts`。
- 改参考展示 / 连线：`ReferenceSelectionBar.vue`、`NodePromptPanel.vue`、`MediaNode.vue` → `useNodeReferences.ts` → `tests/references.spec.ts`。
- 改文件导入 / 节点数据：`CanvasPage.vue` → `useMediaNodes.ts` → `media.ts` → `tests/media-nodes.spec.ts`。
- 改启动 / 构建：`frontend/package.json` → `vite.config.ts` → `README.md`。
- 了解原型：仅在需要时读取 `design/figma-import/README.md` 和相关设计文件。

OSS 保存文件，PostgreSQL 保存画布快照、资源元数据和任务历史。首页可新建或打开独立画布，恢复草稿、模型、视口、关系及已存素材，并继续查询任务。临时本地文件和未转存的供应商链接不能承诺长期恢复。现已通过邮箱密码登录；未配置 DATABASE_URL 时登录和业务接口不可用。画布、素材和任务均检查当前用户所有权。实际状态见 `docs/canvas-library.md`、`docs/persistence.md`、`docs/object-storage.md` 和 `backend/README.md`。
