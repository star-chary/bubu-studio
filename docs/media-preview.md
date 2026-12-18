# 节点预览等待与重试

[MediaNode.vue](../frontend/src/components/MediaNode.vue) 开始读取素材后等待 30 秒，超时只提示加载较慢，原请求继续。浏览器报告加载错误时才显示失败。已生成但尚未转存的结果会提示“素材已生成”。成功、失败、重试或卸载都会清理计时器。

点击“重新加载预览”时，[useMediaNodes.ts](../frontend/src/canvas/useMediaNodes.ts) 递增本页的 `previewAttempt`，重新挂载媒体元素，隔离旧请求的迟到事件。系统不自动循环重试。

- 已保存的素材重新读取 `/api/assets/content?key=...`。附加的尝试次数用于区分浏览器请求，不改变素材键，也不写入画布快照。
- 临时生成结果沿用当前签名地址，不追加参数，也不会回退到节点的旧素材。签名已过期时，重新读取可能仍然失败。
- 无可恢复地址的本地文件需重新选择。持续失败时检查会话、素材归属、网络和浏览器解码能力。

**重试预览只读取已有内容。** 它不重新生成、上传或转存，也不会新增积分结算。全屏预览和下载见[节点素材工具](./node-media-tools.md)。回归用例见 [preview-retry.spec.ts](../frontend/tests/preview-retry.spec.ts)。
