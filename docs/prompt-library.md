# 公开提示词库

[首页导航](../frontend/src/views/HomeShell.vue)的“提示词”进入 `/?view=prompts`。访客可以搜索、翻看多图、放大和复制文字。`GET /api/prompts` 分页返回内容，`GET /api/prompt-images/:id` 按图片记录查找 OSS 对象键。私有画布素材仍由 `/api/assets/content` 校验登录和归属。

## 发布与删除

[管理页面](../admin/src/PromptsPage.vue)通过 `/api/admin/prompts` 及子路径管理内容，后端校验登录、管理员身份、请求来源和 CSRF。**文字保存后立即公开**，图片随后依次上传。部分失败时编辑页保留待上传文件，重试沿用原图片 ID，避免重复添加。

[数据库迁移 009](../backend/internal/persistence/migrations/009_prompt_library.sql) 中，`prompt_library` 存标题和正文，`prompt_library_images` 通过 `prompt_id` 关联多张图片，每条图片记录指向独立的 OSS 对象。删除整条提示词时，[持久化层](../backend/internal/persistence/prompt_library.go)先锁定主记录，防止并发上传遗漏清理，再将对象键写入 `prompt_image_cleanup` 并级联删除图片记录。

数据库事务提交后才尝试删除 OSS 对象。清理失败时，[后端](../backend/internal/server/prompt_library.go)在管理员下次打开列表或删除内容时继续尝试，没有定时清理任务。若上传后登记、补偿删除和清理入队均失败，需查看日志中的对象键人工核对。

## 上传排查

单张图片上限 20 MiB，格式按[服务端文件检测](../backend/internal/storage/media.go)判断。大图返回 413 时检查生效的 Nginx 配置是否包含[管理图片专用上传规则](../deploy/nginx/studio.example.conf)，避免被常规 API 的 2 MiB 限制拦截。回归用例见[前台](../frontend/tests/prompt-library.spec.ts)、[管理端](../admin/tests/prompts.spec.ts)和[后端](../backend/internal/server/prompt_library_test.go)。
