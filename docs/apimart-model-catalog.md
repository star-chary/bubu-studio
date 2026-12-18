# 固定模型与基础参数

图片、视频型号、基础参数和固定积分价格随前后端发布。打开画布不请求供应商目录或参数 Schema。旧的 `GET /api/model-catalog` 和浏览器目录缓存均不再使用。

- 网页图片菜单同时提供方舟 Lite / Pro 和 APIMart。网页视频菜单只提供 APIMart，保留旧方舟视频节点的参数和执行逻辑。
- [MCP 模型列表](../backend/internal/server/mcp_generation.go)还会列出[四款方舟视频模型](./video-models.md)。APIMart 网页和 MCP 均将 Nano Banana 2.1 单张和多张合为一个选项。
- APIMart 新任务必须具有可用模型定义和[固定积分价格](./apimart-fixed-credits.md)。历史定义供回显和已有任务使用，模型下架后不能据此新建任务。

## 实际数据流

```text
staticModelCatalog.ts + image_models.json + video_models.json + billing_models.json
  → ImageModelSelect（直接显示模型）
  → CatalogParameterForm / CatalogParameterField（直接显示基础参数）
  → 节点 modelSelection
  → 原有画布保存接口
  → canvases.snapshot JSONB
```

原有方舟节点继续使用 `imageModels.ts` / `videoModels.ts`。图片菜单用分隔线区分供应商，条目显示型号名称，APIMart 读屏标签保留供应商名称。
配置中的常用、候选、专用标记仅用于内部维护，不拆分界面分组。
已移出清单的历史型号、未知参数、复杂参数对象仍可保存，不自动切换到其他型号。

## 参数开放范围

面板只允许比例、清晰度、视频时长、生成音频、生成数量五类；不支持的类别不展示，固定能力只读展示。
不再有“更多设置”、随机种子、输出格式、源任务 ID 或素材 URL 等额外编辑项。
各型号的供应商文档及项目取舍见[参数来源](./apimart-parameter-sources.md)。

- 比例使用文档确认的选项卡片；清晰度使用等宽按钮。
- 连续时长使用滑块和数值框；离散时长保持离散，特殊值与连续范围分开。
- 当前开放模型不展示 `-1` 自动时长；专用工作流和历史模型保留原参数定义。
- 视频的音频开关沿用型号自己的 `audio` 或 `generate_audio` 字段。部分固定有声的型号隐藏开关。
- 前端基础项隐藏不改变历史草稿。修改基础项仅更新该字段、处理别名及受其联动影响的基础值，高级字段完整保留。

历史 Midjourney 的 `optionId` 区分 v8.2、v8.1、v7 和 Niji 7，持久化的 `modelId` 均为 `midjourney`，按 `version` 和 `niji` 恢复选项。`hd` 仅对应 v8.1 / v8.2。旧草稿的 `catalogVersion` / `schemaVersion` 记录静态配置版本，与任务报价的 `priceVersion` 分开。

## 核心文件与验收

- `frontend/src/models/staticModelCatalog.ts`：固定型号与文档参数；菜单版本身份。
- `frontend/src/models/modelCatalog.ts`：参数校验、初值、别名与草稿读取。
- `frontend/src/components/ImageModelSelect.vue`：固定模型分组、搜索和键盘选择。
- `frontend/src/components/CatalogParameterForm.vue` / `CatalogParameterField.vue`：五类参数控件。
- `frontend/src/canvas/useMediaNodes.ts`：保存模型与基础参数修改，保留历史高级字段。
- `frontend/tests/static-models.spec.ts` 覆盖可选清单、无需请求目录、基础参数与历史草稿恢复。
- `backend/internal/server/model_selection_test.go`：生成隔离、供应商身份与旧目录路由移除。

```powershell
Set-Location frontend
npm run build
npm run test:e2e -- tests/static-models.spec.ts tests/image-models.spec.ts tests/video-controls.spec.ts
Set-Location ../backend
go test ./...
go vet ./...
```

数据库集成测试只使用以 `_test` 结尾的独立测试数据库，不使用业务库。
