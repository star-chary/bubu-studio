# 画布文本节点

在画布空白处右键或触屏长按，选择“添加节点 → 文本”。文字可直接编辑，支持拖动、对齐、复制和删除。图片或视频生成节点通过“文本”按钮按顺序关联多个文本节点。

## 提交时拼接

[网页端](../frontend/src/canvas/useMediaNodes.ts)按 `textReferenceIds` 顺序读取当前正文，跳过空白段落，以空行分隔后放在节点自身提示词之前。[MCP 生成](../backend/internal/server/mcp_generation.go)使用已保存的画布快照，按[相同规则](../backend/internal/persistence/prompt.go)拼接，未保存的网页改动对 MCP 不可见。

普通 `@` 保留原文，素材标签由[提示词引用](./prompt-mentions.md)单独处理。完整输入按[所选模型](./prompt-limits.md)校验。编辑文本会影响下次生成，删除文本节点会同时移除其他节点对它的连接。已提交任务仍保留当时的输入。

## 存储与兼容性

- 正文以 `kind: "text"` 和 `text` 保存在 `canvases.snapshot`。文字连接和媒体的 `referenceIds` 分开，文本节点无需 OSS 对象，也不能独立生成。
- [编辑框](../frontend/src/components/TextNode.vue)限制 10,000 个 UTF-16 代码单元，部分表情占两个。后端还会检查正文长度、节点总数和[快照大小](./persistence.md)。
- 画布保存文本节点后使用 `formatVersion: 1`，即使删除全部文本也保留标记。[后端写入](../backend/internal/persistence/auth.go)同时核对画布版本与格式版本，防止旧客户端覆盖新字段。遇到旧页面时需先保留未保存的内容，再更新页面。

回归用例见 [text-nodes.spec.ts](../frontend/tests/text-nodes.spec.ts) 和 [mcp_text_node_test.go](../backend/internal/server/mcp_text_node_test.go)。
