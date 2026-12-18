# 上传素材节点替换

选中上传的图片、视频或音频节点，点击右上角的替换按钮选择同类型文件。生成节点和文本节点没有此入口。原文件正在上传或复制时，需等待操作完成。

1. [useMediaNodes.ts](../frontend/src/canvas/useMediaNodes.ts) 检查文件类型、大小和[本地预览](../frontend/src/canvas/replacementMedia.ts)。临时画布仅切换本地文件，刷新后丢失。
2. 普通画布先保存快照，再用原画布 ID 和节点 ID 调用 `POST /api/assets`。后端校验节点与真实文件类型，写入独立 OSS 对象和新的 `assets` 记录。
3. 收到有效的保存结果后，页面更新名称和预览。节点 ID、`referenceIds`、首帧和 [`promptParts`](./prompt-mentions.md) 绑定不变。下次生成按新素材重新校验，旧素材和已提交任务仍保留。

取消或明确失败时保留原素材。上传中断或响应异常导致结果无法确认时，页面标记 `replacementUncertain`，暂停再次替换和使用该素材生成。先刷新画布核对最新记录，系统不会自动重传。

回归用例见 [replace-media.spec.ts](../frontend/tests/replace-media.spec.ts)。模拟接口不能验证真实 OSS 写入、数据库恢复和手机真机交互。
