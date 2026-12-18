# 对象存储与上传排查

画布媒体和提示词图片使用阿里云 OSS。PostgreSQL 保存画布、资源索引及元数据。打赏凭证和收款码单独保存在 PostgreSQL，见[管理端说明](admin.md)。

## 配置与权限

配置来自[后端模板](../backend/.env.example)，实际凭据仅写入后端环境或本地忽略的 `backend/.env.local`。重启后生效。`OSS_ENABLED` 默认为关闭，显式启用时缺少必填项会阻止启动。

| 配置 | 作用 |
| --- | --- |
| `OSS_REGION`、`OSS_BUCKET` | 私有桶及其地域 |
| `OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET` | 后端访问凭据，STS 临时凭据另需 `OSS_SESSION_TOKEN` |
| `OSS_ENDPOINT` | 可选，默认按地域推导。自填时使用阿里云 HTTPS 服务地址，省略桶名、端口、路径和参数 |
| `STORAGE_PREFIX`、`STORAGE_ENV` | 默认 `frame-space` 和 `dev`。开发与生产使用不同前缀或环境 |
| `FFPROBE_PATH` | 音视频探测工具，未配置时从 PATH 查找 `ffprobe` |

[权限示例](../backend/oss-policy.example.json)仅包含指定开发路径的 `oss:GetObject` 和 `oss:PutObject`。部署时核对实际桶和前缀。节点复制需要读源对象、写目标对象。[提示词图片清理](prompt-library.md)与 [MCP 上传失败清理](../backend/internal/server/mcp_upload.go)会尝试删除对象，另需核对对应路径的 `oss:DeleteObject` 权限。不要公开整个桶。

[对象命名](../backend/internal/storage/keys.go)由后端生成，画布文件使用独立资源 UUID，不以原文件名拼接路径。写入时声明私有 ACL 并禁止覆盖。

```text
{前缀}/{环境}/canvases/{画布ID}/{uploads或generated}/{images或videos或audios}/{节点ID}/{资源ID}.{扩展名}
{前缀}/{环境}/prompt-library/{提示词ID}/{图片ID}.{扩展名}
```

## 画布文件流转

1. 浏览器保留本地 `blob:` 预览，先保存上传节点。`GET /api/storage/config` 返回 `enabled` 和 `maxImageBytes`、`maxVideoBytes`、`maxAudioBytes`。未启用 OSS 时本地预览无法替代云端保存。
2. `POST /api/assets?canvasId=<UUID>&nodeId=<UUID>` 以 `application/octet-stream` 发送单个原始文件。[上传接口](../backend/internal/server/assets.go)校验会话、CSRF、画布归属、上传节点和类型。后端在工作目录的 `.storage-tmp/` 暂存，按真实文件内容校验，音视频还会用 `ffprobe` 读取参数。
3. 后端写入 OSS，登记 `assets` 后返回 201。返回值含 `key`、`url`、`kind`、`contentType`、`bytes`、`source`、`canvasId` 和 `nodeId`。替换需同类型，历史对象不会被覆盖。见[替换素材](media-replacement.md)与[节点复制](node-copy.md)。
4. `GET /api/assets/content?key=<Object Key>` 先沿 `assets → canvases` 检查当前用户归属，随后由后端读取私有对象。支持单段 Range，分段成功返回 206 与 `Content-Range`。媒体响应为 `private, no-store`。公开提示词图片另走 `/api/prompt-images/:id`。

| 画布文件 | 允许格式 | 单文件上限 |
| --- | --- | --- |
| 图片 | JPEG、PNG、WebP、GIF、AVIF、BMP | 20 MiB |
| 视频 | MP4、WebM、MOV、M4V、OGV | 200 MiB |
| 音频 | WAV、MP3 | 15,000,000 字节 |

以上来自[媒体校验](../backend/internal/storage/media.go)。浏览器可播放性和供应商参考素材限制另行判断。[站点模板](../deploy/nginx/studio.example.conf)对 `/api/assets` 与 `/mcp/uploads` 使用 [200 MiB 片段](../deploy/nginx/frame-space-upload-size.conf)并关闭请求体缓冲。后端上传超时为 120 秒，慢网仍可能失败。请求头通过不能证明完整大文件传输成功。当前没有浏览器直传、分片或断点续传。

## 生成结果与恢复

- 后端为合规的参考素材签发短期读取地址。生成结果先记入任务，转存执行器再从供应商地址下载、校验并写入 OSS。下载限制见 [download.go](../backend/internal/storage/download.go)。
- 图片生成成功但转存失败时可能仍有临时地址和 `storageError`，应及时下载。点击生成会创建新任务。视频进入 `storage_failed` 时，可用 `POST /api/tasks/:taskId/storage-retries` 只重试保存原结果。
- 持久交付后才结算积分。供应商提交结果不明或转存异常时，查看原任务及积分状态，禁止自动重发生成请求。见[持久化](persistence.md)和[积分规则](test-credits.md)。

## 上传失败排查与恢复

先确认错误发生在浏览器、Nginx、Go、OSS 还是 PostgreSQL。413 常见于网关或媒体大小限制，415 需核对文件内容和节点类型，429 可能是上传并发已满。未启用存储返回 503。[OSS 客户端](../backend/internal/storage/oss.go)的连接超时为 15 秒、读写超时为 60 秒。

`PutObject` 仅在尚未取得 HTTP 连接、故障可恢复且输入可回卷时重试。最多尝试 3 次，间隔 300 和 600 毫秒，始终复用同一 Key 与原始字节。已连接后超时可能已写入对象，服务不会自动重传。此规则只适用于存储请求。

| [错误分类](../backend/internal/storage/oss_errors.go) | 检查项 |
| --- | --- |
| `STORAGE_TIMEOUT`、`STORAGE_DNS_FAILED`、`STORAGE_NETWORK_FAILED` | 后端网络、代理、DNS、上传耗时 |
| `STORAGE_TLS_FAILED`、`STORAGE_CLOCK_SKEW` | 证书和系统时间 |
| `STORAGE_ACCESS_DENIED`、`STORAGE_CREDENTIALS_INVALID`、`STORAGE_BUCKET_CONFIG_INVALID` | 访问权限、凭据有效性、桶名与地域 |
| `STORAGE_ACCOUNT_UNAVAILABLE`、`STORAGE_SERVICE_UNAVAILABLE` | 云账号和上游状态 |
| `STORAGE_OBJECT_EXISTS`、`STORAGE_CANCELED` | 禁止覆盖保护或请求取消 |

保留脱敏错误码、请求编号和耗时，避免记录密钥、签名 URL 或原始上游响应。若当前页面仍保有上传文件，可点击“重新保存”。刷新丢失本地文件后需重新选择。OSS 和数据库不能一起回滚，写入后登记失败、响应丢失或进程中断可能留下孤立对象或暂存文件。删除画布节点不会自动清理历史媒体。
