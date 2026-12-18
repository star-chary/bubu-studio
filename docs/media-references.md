# 画布素材与模型参考

## 上传与恢复

画布上传文件时，浏览器先创建本地预览，保存节点，再调用 `POST /api/assets` 上传原始字节。后端核对登录账号、画布、上传节点和真实文件类型，将文件写入私有 OSS，把对象键、归属和媒体参数登记到 PostgreSQL 的 `assets`。刷新后通过 `GET /api/assets/content?key=...` 鉴权读取。详见[对象存储](./object-storage.md)。

- `GET /api/storage/config` 返回上传限制。[文件检测](../backend/internal/storage/media.go)允许图片 20 MiB、视频 200 MiB、音频 15,000,000 字节。浏览器能预览的格式仍可能被服务端拒绝。
- [音视频探测](../backend/internal/storage/probe.go)优先使用 `FFPROBE_PATH`，否则从 PATH 查找 `ffprobe`，限制 10 秒和 256 KiB 输出。探测失败时先查后端运行环境和文件，上传未完成前应保留本地页面。

## 引用关系与生成校验

[useNodeReferences.ts](../frontend/src/canvas/useNodeReferences.ts) 将所选来源节点 ID 按顺序写入 `referenceIds`，缩略图、分类编号和连线由此计算。删除引用会重新编号，保留源素材。已保存素材暂时预览失败时保留连接。[提示词标签](./prompt-mentions.md)绑定节点 ID，手写编号不会自动调整。

- 图片只引用图片。音频仅作为上传素材，在支持的参考模式下通过“参考”加入。文本使用独立的[文本连接](./text-node.md)。
- 文生视频忽略已有素材连线，提示词中不能含素材标签。图生视频只提交 `firstFrameId` 指定的图片。其他模式按所选模型校验类型、数量、大小和时长。
- 生成前检查保存状态、素材归属及重复键。可播放的文件也可能不满足模型要求。[单份视频参考校验](../backend/internal/storage/video_reference.go)对视频要求 MP4 或 MOV、H.264 或 H.265、24～60 FPS、最大 200,000,000 字节，和上传上限有区别。若提示缺少服务端媒体参数，需重新上传。
- [前端参考校验](../frontend/src/canvas/videoReferences.ts)区分方舟和 APIMart 模型。后端还会核对实际资源及模型限制。已提交任务固定当时的素材键，之后[替换素材](./media-replacement.md)不会回写旧任务。

回归用例在 `frontend/tests/` 的 `references.spec.ts`、`audio-references.spec.ts`、`video-reference-rules.spec.ts` 和 `apimart-video.spec.ts`。
