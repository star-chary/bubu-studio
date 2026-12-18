# 提示词素材标签与优化

## 编辑引用

在图片或视频生成节点输入 `@`，从本画布的图片和视频中搜索并选择。菜单支持方向键、Enter、Esc 和窄屏分类返回，输入法组词时暂停快捷键。图片节点只接受图片。音频走[媒体参考](./media-references.md)，正文连接走[文本节点](./text-node.md)。

[PromptEditor.vue](../frontend/src/components/PromptEditor.vue) 插入完整标签，[useNodeReferences.ts](../frontend/src/canvas/useNodeReferences.ts) 同步更新 `referenceIds`。同一素材可多次提及，只添加一次参考。空节点、未保存、加载失败、正在生成或归属不符的素材不能新增标签。

- 删除一次提及会保留参考和连线。移除参考或删除来源后，原标签保留并显示失效。需恢复关联或移除失效标签才能生成。
- 标签作为整体删除、撤销或重做。复制和粘贴仅交换纯文本，手写或粘贴的 `@名称` 不自动绑定素材。
- 文生视频不能带素材标签。图生视频的标签只能指向选定首帧。

## 草稿与任务

[画布快照](./persistence.md) 中的 `promptParts` 保存文字及结构化片段。引用片段以 `nodeId` 绑定来源，`kind` 指明类型，`name` 保留插入时的名称。显示编号随附件顺序变化。兼容字段 `prompt` 由文字和 `@名称` 拼成，删除全部标签后可省略 `promptParts`。

[后端校验](../backend/internal/persistence/prompt.go)要求两种表示一致，限制最多 1000 个片段，并检查类型、UUID、自引用和名称。草稿允许保留失效标签以便修复。生成时才固定素材键和提交文本，后续编辑不会更改既有任务。最终长度按[模型规则](./prompt-limits.md)计算。

## 优化提示词

点击优化时，[usePromptOptimization.ts](../frontend/src/canvas/usePromptOptimization.ts) 将标签及能识别的手写编号替换为有序占位符，只提交本节点的文字、类型和可用字数。引用的文本节点保留原文。有长度限制时会为这些文字预留空间。

`POST /api/prompts/optimize` 使用[图片或视频规则](../backend/internal/server/prompt_optimization.go)调用 [APIMart 文本模型](../backend/internal/apimart/prompt_optimization.go)，会产生独立的供应商请求。前端核对草稿状态、占位符数量与顺序和最终长度，校验通过后直接应用并支持撤销。失败或草稿已变动时保留现有输入。直接生成不经过这个接口。

回归用例见 [prompt-mentions.spec.ts](../frontend/tests/prompt-mentions.spec.ts) 和 [prompt_optimization_test.go](../backend/internal/server/prompt_optimization_test.go)。
