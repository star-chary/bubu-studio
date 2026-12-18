# 节点删除

在媒体或文本节点上右键、触屏长按后选择“删除”，也可以选中后按 Delete。[CanvasPage.vue](../frontend/src/views/CanvasPage.vue) 在文本编辑、输入法组词、参考选择和对话框打开时屏蔽删除快捷键，忽略组合键和持续按键的重复事件。

1. 关闭对应的工具、提示词或预览面板。[useMediaNodes.ts](../frontend/src/canvas/useMediaNodes.ts) 移除节点，释放本地预览地址，清理等待队列，取消该节点在浏览器中的上传、替换和复制请求。
2. [useNodeReferences.ts](../frontend/src/canvas/useNodeReferences.ts) 清除失效的媒体引用、首帧和文本连接，重新计算缩略图与连线。提示词中的 [`@` 标签](./prompt-mentions.md)保留原名称并标为失效，需修复或移除才能生成。删除目标节点会保留来源节点。
3. 普通画布通过[自动保存](./persistence.md)更新 `canvases.snapshot`。返回首页时会等待保存完成。临时画布仅修改本页。

**删除节点不会取消已提交的任务或退回积分。** 后端继续执行和结算，迟到的任务结果不会重建已删除节点。已有任务记录、素材记录和 OSS 对象仍保留。浏览器取消请求也无法撤回服务端已经完成的写入。

回归用例见 [node-deletion.spec.ts](../frontend/tests/node-deletion.spec.ts)。
