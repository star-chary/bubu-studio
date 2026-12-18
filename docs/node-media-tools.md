# 节点素材工具与输入框定位

[CanvasPage.vue](../frontend/src/views/CanvasPage.vue) 分别维护工具栏、全屏预览和提示词面板的目标节点。点击上传或生成的媒体节点可显示“下载”和“放大”，空节点按钮禁用。只有图片、视频生成节点显示提示词。选择参考时隐藏工具栏，点击来源节点不会切换提示词编辑目标。

- **下载**通过 [mediaActions.ts](../frontend/src/canvas/mediaActions.ts) 优先读取当前地址，必要时使用已保存的素材地址。同源请求沿用登录会话，外部下载不附带应用凭据。检查响应状态、大小和媒体类型后，按内容类型补全文件后缀。浏览器需要先读取完整文件，大文件会占用临时内存。切换节点或地址会取消进行中的读取。
- **放大**打开[全屏预览](../frontend/src/components/MediaPreviewDialog.vue)，暂停节点内播放器。关闭或按 Esc 时释放预览播放器。超过 30 秒只提示等待，失败时可关闭后重试。节点内的重试逻辑见[预览重试](./media-preview.md)。
- **提示词面板**的顶部固定在节点底部下方 12 个屏幕像素，按窗口宽度约束水平位置。画布缩放改变锚点，面板本身不缩放，底部空间不足时可能被裁切。

这些操作不创建生成任务。临时结果可能因签名过期或跨域限制无法下载。回归用例见 [node-media-tools.spec.ts](../frontend/tests/node-media-tools.spec.ts) 和 [prompt-panel.spec.ts](../frontend/tests/prompt-panel.spec.ts)。
