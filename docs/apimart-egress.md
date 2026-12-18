# APIMart 出站与单次提交

**每个图片或视频生成任务最多向 APIMart 提交一次。** 断连、切换线路或重启后，不能凭网络错误判断供应商未受理。新建任务可能再次扣费。

## 出站路径

[后端启动](../backend/cmd/server/main.go)读取 `APIMART_PROXY_URL`。留空沿用 Go 默认传输。配置时只接受无凭据、路径和查询参数的本机 HTTP 代理地址，如 `http://127.0.0.1:18797`，无效值会阻止启动。

```text
APIMart 图片、视频、提示词优化请求
  → Go 专用客户端 → 可选本机代理 → TLS 校验 → APIMart
结果转存 → 独立媒体下载器 → OSS
```

代理只影响 APIMart 客户端，代理不可用时不会回退直连。方舟、OSS 和供应商结果下载使用各自的连接。模型列表正常只能证明该次请求可达。

[服务模板](../deploy/systemd/frame-apimart-proxy.service)通过 systemd 凭据把 `/etc/frame-space/apimart-proxy.json` 交给动态用户。真实配置由 root 保管，权限 `0600`。[线路示例](../deploy/mihomo/apimart-proxy.example.yaml)仅含占位值，限制目标为 `api.apimart.ai`，每 300 秒检查线路。静态配置不会自动同步订阅或续期。

## 查任务时先看状态

| 现场 | 处理 |
| --- | --- |
| `submitting` 阶段中断、响应丢失或无法确认受理 | 保留 `SUBMISSION_UNKNOWN` 和待核查积分。按任务记录与供应商账单核实，不自动重发、解冻或扣款 |
| 已持久化 `provider_task_id` | 按原供应商任务 ID 查询。线路切换只改变后续连接 |
| 已拿到结果但转存失败 | 单独排查下载域名、临时地址和 OSS。按[队列恢复规则](generation-queue.md)处理 |
| 供应商明确拒绝 | 按错误分类和[积分规则](test-credits.md)处理 |

[创建请求](../backend/internal/apimart/videos.go)使用独立连接、不可重放的请求体，禁用重定向，将 HTTP 协议和 TLS 的 ALPN 同时限定为 HTTP/1.1。图片、视频和提示词优化共用该提交客户端。只读轮询使用另一客户端。[提交日志](../backend/internal/apimart/submission_trace.go)记录任务 ID、网络阶段、HTTP 状态、原因和耗时。排查时不要记录凭据、提示词、签名链接和供应商原始响应。

## 维护与回归

- [代理测试](../backend/internal/apimart/proxy_test.go)和[单次提交测试](../backend/internal/apimart/submission_safety_test.go)覆盖代理校验、响应丢失、线路切换和协议协商。验证 TLS 时保留默认客户端继承的配置，避免遗漏 HTTP/2 协商问题。
- 更新线路前隔离检查主备连接。切换后等待监听就绪，分别验证允许目标可达和其他目标被拒绝。仅检查 CONNECT 响应不足以证明目的地限制生效。
- 避免长时间锁定任务表。历史维护曾超过执行器锁等待上限，导致后端重启。切换前后核对活动任务、待核查积分、服务进程和健康接口。
- 2026-10-29 的协议修复、个别任务处理和 2026-11-04 的线路变更见 `git show 3486acd:docs/apimart-egress.md`。当时的只读验收、线路状态和个案处理决定不能直接用于新任务。
