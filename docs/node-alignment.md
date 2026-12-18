# 节点拖动与吸附

[useNodeAlignment.ts](../frontend/src/canvas/useNodeAlignment.ts) 在单节点拖动时读取 Vue Flow 的原始位置。媒体用展示框，文本用固定编辑框，排除标题、工具栏、提示词面板和隐藏节点。参考选择期间停用吸附。

[nodeAlignment.ts](../frontend/src/canvas/nodeAlignment.ts) 分别比较横向和纵向的两条边与中心，允许边缘对齐中心。每个方向优先选择修正量最小的目标，并列时先选附近节点，再选同类边或中心。距离按缩放比例换成屏幕 CSS 像素，6 像素内吸附，超过 10 像素释放，避免临界位置反复跳动。

拖动时替换节点的 `position` 对象，保留 Vue Flow 内部的原始指针记录，避免指针无法脱离吸附。[参考线组件](../frontend/src/components/NodeAlignmentGuides.vue) 将匹配结果换算到当前视口。松手、失焦、取消触摸或删除相关节点会清除提示。只有节点坐标进入[画布快照](./persistence.md)，参考线和吸附对象只保存在页面内。

回归用例见 [node-alignment.spec.ts](../frontend/tests/node-alignment.spec.ts)。
