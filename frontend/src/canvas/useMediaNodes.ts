import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useVueFlow, type Node, type XYPosition } from '@vue-flow/core'
import { getMediaKind, getPreviewSize, previewRetryURL, isApimartNode, type MediaDimensions, type MediaKind, type MediaNodeData } from './media'
import { previewReplacement } from './replacementMedia'
import { DEFAULT_IMAGE_MODEL, maxReferenceImages, normalizeImageOptions, type ImageModelId, type ImageOptions } from '../models/imageModels'
import { copyAsset, getStorageConfig, uploadAsset } from '../api/assets'
import { auth } from '../auth/session'
import { useCanvasSession } from './useCanvasSession'
import { submitTask, retryTaskStorage, type GenerationTask, type TaskInput, type TaskReference } from '../api/persistence'
import { VIDEO_MODEL, normalizeVideoOptions, type VideoMode, type VideoModelId, type VideoOptions } from '../models/videoModels'
import { apimartReferencesError, videoReferencesError } from './videoReferences'
import { draftParts, generationPrompt, hasPromptReferences, normalizeParts, promptText, type PromptPart } from './prompt'
import { normalizeParametersFor, parameterValuesFor, referenceCapability, validParameterValue, type ModelSelection } from '../models/modelCatalog'
import { MODEL_CONFIG_VERSION, catalogModelFor } from '../models/staticModelCatalog'
import { apimartVideoEnabled, apimartVideoInput } from '../models/apimartVideo'
import { apimartImageCount, apimartImageEnabled, apimartImageInput, apimartImageProviderModel, apimartNativeImageBatch } from '../models/apimartImage'
import { apimartImageDefinition } from '../models/apimartImageDefinitions'
import { apimartVideoModes, compatibleVideoMode } from '../models/apimartVideoDefinitions'
import type { CreditQuote } from '../api/credits'
import type { TextNodeData } from './textNode'

interface AcceptedGeneration { input: TaskInput; quote?: CreditQuote; count?: number }
interface CopiedNode { data: MediaNodeData | TextNodeData; file?: File }

export function useMediaNodes(flowId: string, requestedId: string, temporary: boolean) {
  const { nodes, addNodes, removeNodes, findNode, updateNodeData } = useVueFlow(flowId)
  const importNotice = ref('')
  const urls = new Map<string, string>()
  const generationRequests = new Map<string, AbortController>()
  const session = useCanvasSession(flowId, requestedId, temporary, applyTask)
  const canvasId = session.canvasId
  const uploadFiles = new Map<string, File>()
  const uploadRequests = new Map<string, AbortController>()
  const replacementRequests = new Map<string, AbortController>()
  const copyRequests = new Map<string, AbortController>()
  const copiedNode = shallowRef<CopiedNode | null>(null)
  const uploadQueue: string[] = []
  const queuedUploads = new Set<string>()
  let activeUploads = 0
  let disposed = false
  let sequence = 0

  function appendNode(data: MediaNodeData | TextNodeData, position: XYPosition) {
    const id = crypto.randomUUID()
    const node: Node<MediaNodeData | TextNodeData> = {
      id,
      type: data.kind === 'text' ? 'text' : 'media',
      position: { ...position },
      data,
      connectable: false,
      ariaLabel: data.name,
    }
    addNodes(node)
    return id
  }

  function createEmptyNode(kind: Exclude<MediaKind, 'audio'> | 'text', position: XYPosition) {
    if (nodes.value.length >= 300) {
      importNotice.value = '每个画布最多 300 个节点，请先清理节点。'
      return
    }
    sequence = Math.max(sequence, ...nodes.value.map((node) => Number(/^(?:图片|视频|文本)节点 (\d+)$/.exec(node.data.name)?.[1] ?? 0))) + 1
    if (kind === 'text') {
      appendNode({ kind, name: `文本节点 ${sequence}`, text: '' }, position)
      return
    }
    // 新节点由用户明确选择供应商和型号，不自动回退到 Ark 默认模型。
    appendNode({ kind, name: `${kind === 'image' ? '图片' : '视频'}节点 ${sequence}`, status: 'empty',
      modelSelection: { provider: 'apimart', modelId: '', parameters: {} },
      ...(kind === 'video' ? { videoMode: 'reference' as const } : {}) }, position)
  }

  function copyNode(id: string, keepReferences: boolean) {
    const node = findNode(id)
    if (!node || (node.type !== 'media' && node.type !== 'text')) return
    // Freeze the node draft and displayed result at the moment of copying.
    // Runtime task state is deliberately excluded from the clipboard.
    const data = JSON.parse(JSON.stringify(node.data)) as MediaNodeData | TextNodeData
    if (data.kind === 'text') {
      copiedNode.value = { data }
      return
    }
    data.generation = undefined
    data.previewAttempt = undefined
    data.replacing = undefined
    data.replacementUncertain = undefined
    if (!keepReferences) {
      data.referenceIds = []
      data.textReferenceIds = []
      data.firstFrameId = undefined
      // The plain prompt already contains the displayed @ labels.
      data.promptParts = undefined
    }
    copiedNode.value = { data, file: uploadFiles.get(id) }
  }

  function pasteNode(position: XYPosition) {
    const clipboard = copiedNode.value
    if (!clipboard) return
    if (nodes.value.length >= 300) {
      importNotice.value = '每个画布最多 300 个节点，请先清理节点。'
      return
    }
    const data = JSON.parse(JSON.stringify(clipboard.data)) as MediaNodeData | TextNodeData
    data.name = `${Array.from(data.name).slice(0, 252).join('')} 副本`
    if (data.kind === 'text') {
      appendNode(data, position)
      return
    }
    data.generation = undefined
    const originalReferences = data.referenceIds ?? []
    const originalTextReferences = data.textReferenceIds ?? []
    data.referenceIds = originalReferences.filter((id) => !!findNode(id))
    data.textReferenceIds = originalTextReferences.filter((id) => findNode(id)?.type === 'text')
    if (data.firstFrameId && !data.referenceIds.includes(data.firstFrameId)) data.firstFrameId = undefined
    const messages: string[] = []
    if (data.referenceIds.length !== originalReferences.length) messages.push('部分参考节点已不存在，请重新选择参考素材。')
    if (data.textReferenceIds.length !== originalTextReferences.length) messages.push('部分文本节点已不存在，请重新选择参考文本。')

    const file = clipboard.file
    const sourceKey = data.copySourceKey ?? (data.storage?.status === 'saved' ? data.asset?.key : undefined)
    data.asset = undefined
    data.previewAttempt = undefined
    data.error = undefined
    if (file) {
      data.url = URL.createObjectURL(file)
      data.copySourceKey = undefined
      data.storage = undefined
      data.status = 'loading'
    } else if (sourceKey) {
      data.copySourceKey = sourceKey
      data.url = `/api/assets/content?key=${encodeURIComponent(sourceKey)}`
      data.storage = { status: 'saving' }
      data.status = 'loading'
    } else if (data.url && !data.url.startsWith('blob:')) {
      data.copySourceKey = undefined
      data.status = 'loading'
      if (data.origin === 'generated' && data.storage?.status !== 'saved') messages.push('复制的结果尚未保存，临时地址失效后无法恢复。')
    } else {
      data.url = undefined
      data.copySourceKey = undefined
      data.storage = undefined
      data.status = data.origin === 'upload' ? 'error' : 'empty'
      if (data.origin === 'upload') data.error = '原素材不可用，请重新上传。'
    }
    const id = appendNode(data, position)
    if (file && data.url) {
      urls.set(id, data.url)
      uploadFiles.set(id, file)
    } else if (sourceKey) {
      void persistCopiedNode(id)
    }
    importNotice.value = messages.join(' ')
  }

  function deleteNodes(ids: string[]) {
    removeNodes(ids)
    for (const node of nodes.value) {
      if (node.type === 'media' && node.data.textReferenceIds?.some((id: string) => ids.includes(id))) {
        updateNodeData(node.id, { textReferenceIds: node.data.textReferenceIds.filter((id: string) => !ids.includes(id)) })
      }
    }
    for (const id of ids) {
      uploadRequests.get(id)?.abort()
      replacementRequests.get(id)?.abort()
      copyRequests.get(id)?.abort()
      uploadFiles.delete(id)
      queuedUploads.delete(id)
      const queued = uploadQueue.indexOf(id)
      if (queued !== -1) uploadQueue.splice(queued, 1)
      const url = urls.get(id)
      if (url) URL.revokeObjectURL(url)
      urls.delete(id)
    }
    // 已提交的任务仍由服务端执行和结算；applyTask 会忽略已删除的节点。
  }

  function updatePrompt(id: string, parts: PromptPart[]) {
    const normalized = normalizeParts(parts)
    if (findNode(id)) updateNodeData(id, { prompt: promptText(normalized), promptParts: hasPromptReferences(normalized) ? normalized : undefined })
  }

  function updateText(id: string, text: string) {
    if (findNode(id)?.type === 'text') updateNodeData(id, { text })
  }

  function updateImageModel(id: string, imageModel: ImageModelId) {
    const node = findNode(id)
    if (node?.data.kind === 'image' && node.data.origin !== 'upload') {
      // 选择 Ark 模型即离开目录草稿；历史 Ark 字段恢复为选择依据。
      updateNodeData(id, { imageModel, imageOptions: normalizeImageOptions(imageModel, node.data.imageOptions), modelSelection: undefined })
    }
  }

  function updateImageOptions(id: string, options: ImageOptions) {
    const node = findNode(id)
    if (node?.data.kind === 'image' && node.data.origin !== 'upload' && !isApimartNode(node.data)) updateNodeData(id, { imageOptions: normalizeImageOptions(node.data.imageModel ?? DEFAULT_IMAGE_MODEL, options) })
  }

  // 选择目录模型：合法旧值保留，不兼容值调整为上游默认或待选择状态。
  function updateModelSelection(id: string, modelId: string) {
    const node = findNode(id)
    if (!node || node.data.origin === 'upload' || node.data.kind === 'audio') return
    const videoMode = node.data.kind === 'video' ? compatibleVideoMode(node.data.videoMode ?? 'reference', apimartVideoModes(modelId)) : undefined
    const model = catalogModelFor(modelId, node.data.kind as 'image' | 'video', undefined, videoMode)
    if (!model || model.provider !== 'apimart') return
    const { value } = normalizeParametersFor(model, node.data.modelSelection?.parameters)
    const selection: ModelSelection = {
      provider: 'apimart', modelId: model.modelId, parameters: value,
      catalogVersion: MODEL_CONFIG_VERSION,
      schemaVersion: model.parameters?.schemaVersion || undefined,
    }
    updateNodeData(id, { modelSelection: selection, ...(node.data.kind === 'video' ? { videoMode } : {}) })
  }

  function updateModelParameter(id: string, key: string, value: unknown) {
    const node = findNode(id)
    const selection = node?.data.modelSelection
    if (!node || !selection?.modelId || node.data.origin === 'upload') return
    const model = catalogModelFor(selection.modelId, node.data.kind as 'image' | 'video', selection.parameters, node.data.videoMode)
    const field = model?.parameters?.parameters.find((parameter) => parameter.key === key)
    if (!model || !field || field.kind === 'fixed') return
    const effective = { ...parameterValuesFor(model, selection.parameters), [key]: value }
    if (value !== undefined && !validParameterValue(field, value, effective)) return
    const parameters = { ...selection.parameters, [key]: value }
    for (const alias of field.aliases ?? []) delete parameters[alias]
    // 编辑基础项时只调整受其联动影响的基础值；历史高级字段完整保留。
    const normalized = normalizeParametersFor(model, effective).value
    for (const other of model.parameters?.parameters ?? []) {
      if (other.key === key || other.kind === 'fixed') continue
      if (!validParameterValue(other, effective[other.key], effective) && normalized[other.key] !== undefined) parameters[other.key] = normalized[other.key]
    }
    updateNodeData(id, { modelSelection: { ...selection, parameters } })
  }

  function referenceInputFor(id: string): { keys: string[]; error: string } {
    const target = findNode(id)
    if (!target) return { keys: [], error: '节点已不存在' }
    const ids: string[] = target.data.referenceIds ?? []
    const apimart = isApimartNode(target.data)
    const limit = apimart ? undefined : maxReferenceImages(target.data.imageModel ?? DEFAULT_IMAGE_MODEL)
    const capability = apimart ? referenceCapability(catalogModelFor(target.data.modelSelection?.modelId ?? '', 'image', target.data.modelSelection?.parameters), 'image') : undefined
    const effectiveLimit = apimart ? (capability?.max ?? undefined) : limit
    const fail = (error: string) => ({ keys: [], error })
    if (effectiveLimit === 0 && ids.length) return fail('所选模型不支持参考图片，请移除参考或切换模型')
    if (effectiveLimit !== undefined && ids.length > effectiveLimit) return fail(`所选模型最多支持 ${effectiveLimit} 张参考图片，请移除多余参考或切换模型`)
    const keys: string[] = []
    const definition = apimart && target.data.modelSelection ? apimartImageDefinition(apimartImageProviderModel(target.data.modelSelection)) : undefined
    const maxReferenceBytes = definition?.maxReferenceBytes
    let referenceBytes = 0
    for (const sourceId of ids) {
      const source = findNode(sourceId)
      if (!source || sourceId === id || source.data.kind !== 'image') return fail('请选择其他图片节点作为参考')
      if (source.data.replacementUncertain) return fail('参考图片的替换结果待确认，请刷新画布')
      if (source.data.replacing) return fail('参考图片正在替换，请等待完成')
      if (source.data.status !== 'ready' || source.data.generation?.status === 'generating') return fail('参考图片正在生成或加载，请等待完成')
      if (source.data.storage?.status === 'saving') return fail('参考图片正在保存，请等待完成后生成')
      if (source.data.storage?.status === 'error') return fail('参考图片保存失败，请先在素材节点重新保存或重新上传')
      const asset = source.data.asset
      if (!asset || source.data.storage?.status !== 'saved') return fail('参考图片尚未保存，请先保存或重新上传素材')
      if (asset.canvasId !== canvasId.value || asset.nodeId !== sourceId || asset.kind !== 'images') return fail('参考图片归属无效，请重新上传')
      if (!apimart) {
        // Ark 的格式与尺寸约束只适用于 Ark 模型；目录模型的素材能力以目录信息为准。
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'].includes(asset.contentType)) return fail('参考图片请使用 PNG、JPEG、WebP、GIF 或 BMP 格式')
        const { width = 0, height = 0 } = source.data
        if (width <= 14 || height <= 14 || width * height > 36_000_000 || width > 16 * height || height > 16 * width) return fail('参考图片宽高须大于 14 像素、宽高比在 1:16～16:1 之间，总像素不超过 3600 万')
      }
      if (keys.includes(asset.key)) return fail('参考图片不能重复')
      if (definition?.maxSingleReferenceBytes && asset.bytes > definition.maxSingleReferenceBytes) return fail('参考图片单张不能超过 20 MB，请压缩或更换图片')
      referenceBytes += asset.bytes
      if (maxReferenceBytes && referenceBytes > maxReferenceBytes) return fail(definition?.modelId === 'gemini-nano-banana-2.1-ext' ? '参考图片总大小不能超过 50 MB，请压缩或减少参考图片' : '参考图片总大小不能超过 11 MiB，请压缩或减少参考图片')
      keys.push(asset.key)
    }
    return { keys, error: '' }
  }

  function effectivePromptPartsFor(id: string): PromptPart[] {
    const node = findNode(id)
    if (!node || node.type !== 'media') return []
    const text = (node.data.textReferenceIds ?? []).map((sourceId: string) => {
      const source = findNode(sourceId)
      return source?.type === 'text' ? (source.data.text ?? '') as string : ''
    }).filter((value: string) => value.trim()).join('\n\n')
    const own = draftParts(node.data)
    return normalizeParts([...(text ? [{ type: 'text' as const, text: text + (promptText(own).trim() ? '\n\n' : '') }] : []), ...own])
  }

  function effectivePromptFor(id: string, parts = effectivePromptPartsFor(id)) {
    const node = findNode(id)
    if (!node || node.type !== 'media') return { length: 0, limit: undefined, labels: {} }
    return generationPrompt(node.data, parts, sourceId => findNode(sourceId)?.data.kind)
  }

  function referenceErrorFor(id: string) {
    const target = findNode(id)
    if (!target) return ''
    if ((target.data.textReferenceIds ?? []).some((sourceId: string) => findNode(sourceId)?.type !== 'text')) return '引用的文本节点已不存在，请重新选择'
    const mode = target.data.modelSelection ? compatibleVideoMode(target.data.videoMode ?? 'reference', apimartVideoModes(target.data.modelSelection.modelId)) : target.data.videoMode
    // 已接入的文生模式忽略素材连线，但不能提交提示词中的素材标签。
    if (target.data.kind === 'video' && (!target.data.modelSelection || apimartVideoEnabled(target.data.modelSelection)) && mode === 'text') {
      return target.data.promptParts?.some((part: PromptPart) => part.type === 'reference')
        ? '文生视频不能包含素材标签，请先移除提示词中的 @ 素材标签' : ''
    }
    for (const part of target.data.promptParts ?? []) {
      if (part.type !== 'reference') continue
      const source = findNode(part.nodeId)
      if (!target.data.referenceIds?.includes(part.nodeId) || !source || source.data.kind !== part.kind) return '提示词中的素材标签已失效，请重新选择参考素材'
    }
    if (target.data.kind !== 'video') {
      const references = referenceInputFor(id)
      if (references.error) return references.error
      const selection = target.data.modelSelection
      if (selection?.modelId === 'seedream-5-0-lite' && !references.keys.length) {
        const model = catalogModelFor(selection.modelId, 'image', selection.parameters)
        if (model && parameterValuesFor(model, selection.parameters).size === 'auto') return '该模型的自动比例需要参考图片，请添加参考图片或选择固定比例'
      }
      return ''
    }
    if (mode === 'image' && (!target.data.firstFrameId || !target.data.referenceIds?.includes(target.data.firstFrameId))) return '请明确选择一张起始图片'
    if (mode === 'image' && target.data.promptParts?.some((part: PromptPart) => part.type === 'reference' && part.nodeId !== target.data.firstFrameId)) return '图生视频只能引用选定的起始图片，请移除其他素材标签'
    const ids: string[] = mode === 'image' ? [target.data.firstFrameId] : target.data.referenceIds ?? []
    const sources = ids.map((sourceId) => findNode(sourceId))
    if (sources.some((source) => !source || source.id === id)) return '参考素材已不存在或引用了自身'
    if (target.data.modelSelection) {
      // 目录草稿节点不套用 Ark 素材规则；限制只来自选中模型的目录信息。
      if (!isApimartNode(target.data)) return ''
      return apimartReferencesError(sources as { id: string; data: MediaNodeData }[], canvasId.value, catalogModelFor(target.data.modelSelection.modelId, 'video'), mode)
    }
    return videoReferencesError(sources as { id: string; data: MediaNodeData }[], canvasId.value, target.data.videoModel ?? VIDEO_MODEL)
  }

  function generationInputFor(id: string): TaskInput | null {
    const node = findNode(id)
    if (!session.ready.value || !session.enabled.value || !node || node.type !== 'media' || node.data.copySourceKey || node.data.replacing || node.data.origin === 'upload' || node.data.kind === 'audio') return null
    const apimart = node.data.kind === 'video' ? apimartVideoEnabled(node.data.modelSelection) : apimartImageEnabled(node.data.modelSelection)
    if (node.data.modelSelection && !apimart) return null
    const parts = effectivePromptPartsFor(id)
    const prompt = node.data.promptParts?.length ? promptText(parts) : promptText(parts).trim()
    const promptParts = node.data.promptParts?.length ? parts : undefined
    const { length, limit } = effectivePromptFor(id, parts)
    if ((limit !== undefined && length > limit) || referenceErrorFor(id)) return null
    if (node.data.kind === 'image') {
      if (!prompt) return null
      const referenceKeys = referenceInputFor(id).keys
      if (apimart) return apimartImageInput(node.data.modelSelection!, { prompt, promptParts, canvasId: canvasId.value, nodeId: id }, referenceKeys)
      const { resolution, ratio } = normalizeImageOptions(node.data.imageModel ?? DEFAULT_IMAGE_MODEL, node.data.imageOptions)
      return { prompt, ...(promptParts?.length ? { promptParts } : {}), model: node.data.imageModel ?? DEFAULT_IMAGE_MODEL,
        imageOptions: { resolution, ratio }, canvasId: canvasId.value, nodeId: id, ...(referenceKeys.length ? { referenceKeys } : {}) }
    }
    const mode = apimart ? compatibleVideoMode(node.data.videoMode ?? 'reference', apimartVideoModes(node.data.modelSelection!.modelId))! : node.data.videoMode ?? 'reference'
    if (apimart) {
      const ids = mode === 'image' ? [node.data.firstFrameId!] : mode === 'reference' ? node.data.referenceIds ?? [] : []
      const references: (TaskReference | null)[] = ids.map((sourceId: string) => {
        const source = findNode(sourceId)
        return source?.data.asset ? { nodeId: sourceId, assetKey: source.data.asset.key, kind: source.data.kind, ...(mode === 'image' ? { role: 'first_frame' as const } : {}) } : null
      })
      if (references.some((ref) => !ref)) return null
      return apimartVideoInput(node.data.modelSelection!, { prompt, promptParts, canvasId: canvasId.value, nodeId: id, mode }, references as NonNullable<TaskInput['references']>)
    }
    if (mode === 'text' && !prompt.trim()) return null
    const model = node.data.videoModel ?? VIDEO_MODEL
    const options = normalizeVideoOptions(model, node.data.videoOptions)
    if (mode === 'text') return { prompt, ...(promptParts?.length ? { promptParts } : {}), model,
      canvasId: canvasId.value, nodeId: id, mode, ...options }
    const references = (node.data.referenceIds ?? []).map((sourceId: string) => {
      const source = findNode(sourceId)
      return source?.data.asset ? { nodeId: sourceId, assetKey: source.data.asset.key, kind: source.data.kind } : null
    })
    if (references.some((reference: unknown) => !reference)) return null
    return { prompt, ...(promptParts?.length ? { promptParts } : {}), model, canvasId: canvasId.value, nodeId: id,
      mode, ...options,
      references: references as NonNullable<TaskInput['references']>,
    }
  }

  function acceptedInputFor(id: string, accepted: AcceptedGeneration): TaskInput | null {
    const current = generationInputFor(id)
    return current && JSON.stringify(current) === JSON.stringify(accepted.input) ? accepted.input : null
  }

  async function generateNodeImage(id: string, accepted: AcceptedGeneration) {
    const quote = accepted.quote
    const node = findNode(id)
    if (!node || node.data.kind !== 'image' || generationRequests.has(id) || node.data.generation?.status === 'generating' || node.data.status === 'loading') return
    const input = acceptedInputFor(id, accepted)
    if (!input) return
    if (!quote) return
    const options = normalizeImageOptions(node.data.imageModel ?? DEFAULT_IMAGE_MODEL, node.data.imageOptions)
    const count = accepted.count ?? 1
    const currentCount = input.provider === 'apimart' ? apimartImageCount(node.data.modelSelection!) : options.count
    if (count !== currentCount) return
    const prompt = input.prompt
    const model = input.model
    const referenceKeys = input.referenceKeys ?? []
    if (nodes.value.length + count - 1 > 300) {
      updateNodeData(id, { generation: { status: 'error', prompt, model, error: '每个画布最多 300 个节点，请减少生成数量或清理节点。' } })
      return
    }
    // 其他模型仍逐张提交；Nano 官方版一次提交，结果分别落到这些节点。
    const ids = [id]
    let slot = 1
    for (let index = 1; index < count; index++) {
      let position: XYPosition
      do {
        position = { x: node.position.x + (slot % 2) * 512, y: node.position.y + Math.floor(slot / 2) * 364 }
        slot++
      } while (nodes.value.some((other) => {
        const size = getPreviewSize(other.data)
        return position.x < other.position.x + size.width + 24 && position.x + 504 > other.position.x
          && position.y < other.position.y + size.height + 48 && position.y + 348 > other.position.y
      }))
      ids.push(appendNode({ kind: 'image', name: `${node.data.name} · ${index + 1}`, status: 'empty', prompt: node.data.prompt,
        promptParts: node.data.promptParts?.map((part: PromptPart) => ({ ...part })), imageModel: node.data.imageModel,
        ...(node.data.modelSelection ? { modelSelection: { ...node.data.modelSelection, parameters: { ...node.data.modelSelection.parameters, ...(node.data.modelSelection.parameters.n !== undefined ? { n: 1 } : {}) } } } : {}),
        imageOptions: { ...options, count: 1 }, referenceIds: [...(node.data.referenceIds ?? [])], textReferenceIds: [...(node.data.textReferenceIds ?? [])] }, position))
    }
    const jobs = ids.map((nodeId) => ({ nodeId, taskId: crypto.randomUUID(), controller: new AbortController() }))
    for (const job of jobs) {
      generationRequests.set(job.nodeId, job.controller)
      updateNodeData(job.nodeId, { generation: { status: 'generating', prompt, model, referenceKeys } })
    }
    let submitted = 0
    try {
      await session.flush()
      if (apimartNativeImageBatch(input)) {
        if (disposed || ids.some((nodeId) => !findNode(nodeId))) throw new Error('目标节点已移除，本次生成未提交。')
        updateNodeData(id, { generation: { status: 'generating', taskId: jobs[0]!.taskId, prompt, model, referenceKeys } })
        const task = await submitTask(jobs[0]!.taskId, { ...input, outputNodeIds: ids, acceptedPoints: quote.points, priceVersion: quote.priceVersion })
        submitted = ids.length
        if (!disposed) session.track(task, true)
        return
      }
      for (const job of jobs) {
        if (disposed) return
        if (!findNode(job.nodeId)) throw new Error('目标节点已移除，剩余图片未提交。')
        updateNodeData(job.nodeId, { generation: { status: 'generating', taskId: job.taskId, prompt, model, referenceKeys } })
        const billing = { acceptedPoints: quote.points, priceVersion: quote.priceVersion }
        const task = await submitTask(job.taskId, { ...input, nodeId: job.nodeId, ...billing })
        submitted++
        if (!disposed) session.track(task, true)
      }
    } catch (error) {
      if (disposed) return
      const message = error instanceof Error ? error.message : '图片提交失败，请稍后重试。'
      if (apimartNativeImageBatch(input)) {
        importNotice.value = `本批图片提交未能确认：${message} 请查看任务记录，避免重复生成。`
        for (const job of jobs) {
          if (findNode(job.nodeId)) updateNodeData(job.nodeId, { generation: { ...findNode(job.nodeId)!.data.generation, status: 'error', prompt, model, referenceKeys, error: message } })
        }
        return
      }
      if (count > 1) importNotice.value = `本批共 ${count} 张，已确认提交 ${submitted} 张。${message} 请查看各节点或任务记录，避免重复生成。`
      for (const [index, job] of jobs.entries()) {
        if (index < submitted || !findNode(job.nodeId)) continue
        updateNodeData(job.nodeId, { generation: { ...findNode(job.nodeId)!.data.generation,
          status: 'error', prompt, model, referenceKeys,
          error: index === submitted ? message : '本批提交已停止，此图片尚未提交，可单独生成。' } })
      }
    } finally {
      for (const job of jobs) if (generationRequests.get(job.nodeId) === job.controller) generationRequests.delete(job.nodeId)
    }
  }

  function updateVideoOptions(id: string, options: VideoOptions) {
    const node = findNode(id)
    if (node?.data.kind === 'video' && !isApimartNode(node.data)) updateNodeData(id, { videoOptions: normalizeVideoOptions(node.data.videoModel ?? VIDEO_MODEL, options) })
  }

  function updateVideoModel(id: string, model: VideoModelId) {
    const node = findNode(id)
    if (node?.data.kind === 'video') {
      // 选择 Ark 模型即离开目录草稿。
      updateNodeData(id, { videoModel: model, videoMode: compatibleVideoMode(node.data.videoMode ?? 'reference', ['text', 'reference']), videoOptions: normalizeVideoOptions(model, node.data.videoOptions), modelSelection: undefined })
    }
  }

  function updateVideoMode(id: string, mode: VideoMode) {
    const node = findNode(id)
    if (!node || node.data.kind !== 'video') return
    const modes = node.data.modelSelection ? apimartVideoModes(node.data.modelSelection.modelId) : ['text', 'reference']
    if (modes.includes(mode)) updateNodeData(id, { videoMode: mode })
  }

  function updateFirstFrame(id: string, sourceId: string) {
    const node = findNode(id)
    if (node?.data.kind !== 'video' || !apimartVideoModes(node.data.modelSelection?.modelId).includes('image') || !node.data.referenceIds?.includes(sourceId) || findNode(sourceId)?.data.kind !== 'image') return
    updateNodeData(id, { firstFrameId: sourceId })
  }

  async function generateNodeVideo(id: string, accepted: AcceptedGeneration) {
    const node = findNode(id)
    if (!node || node.data.kind !== 'video' || generationRequests.has(id) || node.data.generation?.status === 'generating') return
    const input = acceptedInputFor(id, accepted)
    if (!input) return
    if (!accepted.quote) return
    const prompt = input.prompt
    const taskId = crypto.randomUUID()
    generationRequests.set(id, new AbortController())
    updateNodeData(id, { generation: { taskId, status: 'generating', prompt, model: input.model } })
    try {
      await session.flush()
      if (disposed || !findNode(id)) return
      const billing = { acceptedPoints: accepted.quote.points, priceVersion: accepted.quote.priceVersion }
      const task = await submitTask(taskId, { ...input, ...billing }, 'video')
      if (!disposed) session.track(task, true)
    }
    catch (error) { if (!disposed && findNode(id)) updateNodeData(id, { generation: { taskId, status: 'error', prompt, model: input.model, error: error instanceof Error ? error.message : '视频提交失败' } }) }
    finally { generationRequests.delete(id) }
  }

  async function retryVideoStorage(taskId: string) {
    const node = nodes.value.find((n) => n.data.generation?.taskId === taskId)
    try { const task = await retryTaskStorage(taskId); if (!disposed) session.track(task) }
    catch (error) { if (node) updateNodeData(node.id, { generation: { ...node.data.generation!, error: error instanceof Error ? error.message : '保存重试失败' } }) }
  }

  function generateNode(id: string, accepted: AcceptedGeneration) { return findNode(id)?.data.kind === 'video' ? generateNodeVideo(id, accepted) : generateNodeImage(id, accepted) }

  function applyTask(task: GenerationTask, force = false) {
    const id = task.input.nodeId
    const current = findNode(id)
    if (!current || current.data.kind !== (task.kind ?? 'image') || task.input.canvasId !== canvasId.value) return
    const previous = current.data.generation
    if (!force && previous?.status === 'generating' && previous.taskId && previous.taskId !== task.id) return
    if (!force && previous?.taskId === task.id && previous.updatedAt && previous.updatedAt >= task.updatedAt) return
    if (!force && previous?.taskId !== task.id && previous?.createdAt && previous.createdAt >= task.createdAt) return
    const running = ['queued', 'preparing', 'submitting', 'running', 'saving'].includes(task.status)
    const failed = ['failed', 'interrupted', 'storage_failed'].includes(task.status)
    const generation: MediaNodeData['generation'] = {
      updatedAt: task.updatedAt, createdAt: task.createdAt, providerStatus: task.providerStatus, pollingError: task.pollingError?.message,
      taskId: task.id, taskStatus: task.status, status: running ? 'generating' : failed ? 'error' : 'idle',
      prompt: task.input.prompt, model: task.input.model, referenceKeys: task.input.referenceKeys,
      error: task.error?.message, errorCode: task.error?.code,
    }
    if (task.status === 'succeeded' && task.result?.url) {
      const result = task.result
      const reuse = current.data.url === result.url && current.data.status === 'ready'
      updateNodeData(id, { generation, origin: 'generated', url: result.url, status: reuse ? 'ready' : 'loading', error: undefined,
        width: reuse ? current.data.width : undefined, height: reuse ? current.data.height : undefined,
        asset: result.asset, storage: result.asset ? { status: 'saved' } : result.storageError ? { status: 'error', error: result.storageError } : undefined })
    } else updateNodeData(id, { generation })
  }

  async function replaceMedia(id: string, file: File) {
    const node = findNode(id)
    if (!node || node.type !== 'media' || node.data.origin !== 'upload' || !session.ready.value || auth.status !== 'authenticated') return
    if (node.data.replacementUncertain) { importNotice.value = '替换结果待确认，请先刷新画布。'; return }
    if (replacementRequests.has(id) || node.data.replacing || node.data.storage?.status === 'saving' || node.data.copySourceKey || queuedUploads.has(id) || uploadRequests.has(id)) {
      importNotice.value = '原素材正在保存，请等待完成后再替换。'
      return
    }
    const kind = node.data.kind as MediaKind
    if (!file.size || getMediaKind(file) !== kind) {
      importNotice.value = `请选择非空的同类型${kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频'}文件。`
      return
    }
    const controller = new AbortController()
    replacementRequests.set(id, controller)
    updateNodeData(id, { replacing: true })
    importNotice.value = ''
    let url: string | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let submitted = false
    try {
      const config = session.enabled.value ? await getStorageConfig() : undefined
      if (config && !config.enabled) throw new Error('素材保存服务未启用。')
      const limit = config && (kind === 'image' ? config.maxImageBytes : kind === 'audio' ? (config.maxAudioBytes ?? 15_000_000) : config.maxVideoBytes)
      if (limit && file.size > limit) throw new Error(kind === 'image' ? '图片不能超过 20 MiB。' : kind === 'audio' ? '音频不能超过 15 MB。' : '视频不能超过 200 MiB。')
      const preview = await previewReplacement(file, kind, controller.signal)
      url = preview.url
      if (!session.enabled.value) {
        if (disposed || controller.signal.aborted || !findNode(id)) return
        const previousURL = urls.get(id)
        updateNodeData(id, { asset: undefined, url, ...preview.dimensions, name: Array.from(file.name).slice(0, 255).join(''), status: 'ready', storage: undefined, error: undefined, previewAttempt: undefined, replacing: false })
        uploadFiles.set(id, file)
        urls.set(id, url)
        url = undefined
        if (previousURL) URL.revokeObjectURL(previousURL)
        return
      }
      await session.flush()
      if (disposed || controller.signal.aborted || !findNode(id)) return
      submitted = true
      timeout = setTimeout(() => controller.abort(), 125_000)
      const asset = await uploadAsset(file, { canvasId: canvasId.value, nodeId: id }, controller.signal)
      if (disposed || controller.signal.aborted || !findNode(id)) return
      if (asset.kind !== `${kind}s` || asset.source !== 'uploads') throw new Error('保存服务返回的素材类型不符。')
      const current = findNode(id)!
      const previousURL = urls.get(id)
      updateNodeData(id, { asset, url, ...preview.dimensions, status: 'ready', storage: { status: 'saved' }, error: undefined,
        previewAttempt: undefined, replacing: false, ...(current.data.origin === 'upload' ? { name: Array.from(file.name).slice(0, 255).join('') } : {}) })
      uploadFiles.delete(id)
      urls.set(id, url)
      url = undefined
      if (previousURL) URL.revokeObjectURL(previousURL)
    } catch (error) {
      if (!disposed && findNode(id)) {
        const uncertain = submitted && (controller.signal.aborted || (error instanceof Error && [
          '文件保存中断，仍可本地预览，请重新保存。', '保存服务未返回正确的文件信息。', '保存服务返回的素材类型不符。',
        ].includes(error.message)))
        if (uncertain) updateNodeData(id, { replacementUncertain: true })
        importNotice.value = uncertain ? '替换结果暂时无法确认，请刷新画布核对后再重试。' : error instanceof Error ? error.message : '素材替换失败，请重试。'
      }
    } finally {
      if (timeout) clearTimeout(timeout)
      if (url) URL.revokeObjectURL(url)
      if (replacementRequests.get(id) === controller) replacementRequests.delete(id)
      if (!disposed && findNode(id)) updateNodeData(id, { replacing: false })
    }
  }

  function saveUploadedNode(id: string) {
    if (findNode(id)?.data.copySourceKey) { void persistCopiedNode(id); return }
    if (disposed || !uploadFiles.has(id) || queuedUploads.has(id) || uploadRequests.has(id)) return
    uploadQueue.push(id)
    queuedUploads.add(id)
    pumpUploads()
  }

  async function persistCopiedNode(id: string) {
    const sourceKey = findNode(id)?.data.copySourceKey
    if (disposed || !sourceKey || copyRequests.has(id)) return
    if (!session.enabled.value) {
      updateNodeData(id, { storage: { status: 'error', error: '当前画布不能保存素材副本。' } })
      return
    }
    const controller = new AbortController()
    copyRequests.set(id, controller)
    updateNodeData(id, { storage: { status: 'saving' } })
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      // The backend reads the pending source from this saved snapshot.
      await session.flush()
      if (disposed || controller.signal.aborted || findNode(id)?.data.copySourceKey !== sourceKey) return
      timeout = setTimeout(() => controller.abort(), 125_000)
      const asset = await copyAsset({ canvasId: canvasId.value, nodeId: id }, controller.signal)
      if (disposed || findNode(id)?.data.copySourceKey !== sourceKey) return
      updateNodeData(id, { asset, url: asset.url, copySourceKey: undefined, storage: { status: 'saved' }, status: 'loading', error: undefined })
    } catch (error) {
      if (!disposed && findNode(id)?.data.copySourceKey === sourceKey) updateNodeData(id, {
        storage: { status: 'error', error: controller.signal.aborted ? '素材复制超时，请重新保存。' : error instanceof Error ? error.message : '素材复制失败，请重新保存。' },
      })
    } finally {
      if (timeout) clearTimeout(timeout)
      copyRequests.delete(id)
    }
  }

  // Restore unfinished copies after refresh or re-authentication.
  watch([session.ready, session.enabled, () => auth.status], ([ready, enabled, status]) => {
    if (ready && enabled && status === 'authenticated') {
      for (const node of nodes.value) if (node.data.copySourceKey) void persistCopiedNode(node.id)
    }
  }, { flush: 'post' })

  function pumpUploads() {
    while (!disposed && activeUploads < 2 && uploadQueue.length) {
      const id = uploadQueue.shift()!
      activeUploads++
      void persistUpload(id).finally(() => {
        queuedUploads.delete(id)
        activeUploads--
        pumpUploads()
      })
    }
  }

  async function persistUpload(id: string) {
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const config = await getStorageConfig()
      const file = uploadFiles.get(id)
      const node = findNode(id)
      if (disposed || !file || !node || node.data.status !== 'ready') return
      if (!config.enabled) {
        updateNodeData(id, { storage: undefined })
        return
      }
      const limit = node.data.kind === 'image' ? config.maxImageBytes : node.data.kind === 'audio' ? (config.maxAudioBytes ?? 15_000_000) : config.maxVideoBytes
      if (file.size > limit) throw new Error(node.data.kind === 'image' ? '图片不能超过 20 MiB，当前仅本地预览。' : node.data.kind === 'audio' ? '音频不能超过 15 MB，当前仅本地预览。' : '视频不能超过 200 MiB，当前仅本地预览。')
      const controller = new AbortController()
      uploadRequests.set(id, controller)
      updateNodeData(id, { storage: { status: 'saving' } })
      await session.flush()
      if (disposed || controller.signal.aborted || !findNode(id)) return
      timeout = setTimeout(() => controller.abort(), 125_000)
      const asset = await uploadAsset(file, { canvasId: canvasId.value, nodeId: id }, controller.signal)
      if (disposed || !findNode(id)) return
      // 保存成功仍复用本地预览，避免正在播放的视频重置，也不重复下载刚上传的文件。
      updateNodeData(id, { asset, storage: { status: 'saved' } })
      uploadFiles.delete(id)
    } catch (error) {
      if (!disposed && findNode(id)?.data.status === 'ready') updateNodeData(id, { storage: { status: 'error', error: uploadRequests.get(id)?.signal.aborted ? '保存超时，文件仍可本地预览，请重新保存。' : error instanceof Error ? error.message : '文件保存失败，请重新保存。' } })
    } finally {
      if (timeout) clearTimeout(timeout)
      uploadRequests.delete(id)
    }
  }

  function failMedia(id: string) {
    const node = findNode(id)
    if (!node || node.data.status === 'empty' || node.data.status === 'error') return
    const retryURL = previewRetryURL(node.data)
    uploadRequests.get(id)?.abort()
    uploadFiles.delete(id)
    const url = urls.get(id)
    if (url) URL.revokeObjectURL(url)
    urls.delete(id)
    updateNodeData(id, {
      status: 'error',
      url: retryURL,
      storage: node.data.origin === 'generated' || node.data.storage?.status === 'saved' ? node.data.storage : undefined,
      error: retryURL ? `${node.data.storage?.status === 'saved' ? '素材已保存' : '素材已生成'}，预览加载失败，请重新加载。` : '无法预览此文件，请检查文件是否损坏或格式是否受浏览器支持。',
    })
  }

  function retryPreview(id: string) {
    const node = findNode(id)
    if (!node || !['loading', 'error'].includes(node.data.status)) return
    const url = previewRetryURL(node.data)
    if (!url) return
    // 只重新读取已有地址；不提交生成、上传或重试转存请求。
    updateNodeData(id, { url, status: 'loading', error: undefined, previewAttempt: (node.data.previewAttempt ?? 0) + 1 })
  }

  function mediaReady(id: string, dimensions: MediaDimensions) {
    const node = findNode(id)
    if (!node || node.data.status !== 'loading') return
    if (node.data.kind === 'audio' ? !dimensions.durationSeconds || !Number.isFinite(dimensions.durationSeconds) : dimensions.width <= 0 || dimensions.height <= 0) {
      failMedia(id)
      return
    }
    updateNodeData(id, { ...dimensions, status: 'ready' })
    if (uploadFiles.has(id)) saveUploadedNode(id)
  }

  function importFiles(files: File[], position: XYPosition) {
    const rejected: string[] = []
    let index = 0
    for (const file of files) {
      const kind = getMediaKind(file)
      if (!kind || !file.size) {
        rejected.push(file.name)
        continue
      }
      // 一次选择的素材按两列放置，预留最大预览尺寸，异步读完也不会相互遮挡。
      const target = { x: position.x + (index % 2) * 512, y: position.y + Math.floor(index / 2) * 364 }
      const url = URL.createObjectURL(file)
      const id = appendNode({ kind, name: file.name, url, origin: 'upload', status: 'loading' }, target)
      urls.set(id, url)
      uploadFiles.set(id, file)
      index += 1
    }
    importNotice.value = rejected.length
      ? `已跳过 ${rejected.length} 个文件：${rejected.join('、')}。请选择非空的图片、视频或 WAV/MP3 音频。`
      : ''
  }

  onBeforeUnmount(() => {
    disposed = true
    for (const controller of uploadRequests.values()) controller.abort()
    for (const controller of replacementRequests.values()) controller.abort()
    for (const controller of copyRequests.values()) controller.abort()
    copyRequests.clear()
    uploadRequests.clear()
    replacementRequests.clear()
    uploadFiles.clear()
    uploadQueue.length = 0
    queuedUploads.clear()
    for (const controller of generationRequests.values()) controller.abort()
    generationRequests.clear()
    for (const url of urls.values()) URL.revokeObjectURL(url)
    urls.clear()
  })

  const hasLocalMedia = () => uploadFiles.size > 0 || replacementRequests.size > 0
  const isSubmitting = () => generationRequests.size > 0
  return { nodes, session, importNotice, copiedNode, copyNode, pasteNode, createEmptyNode, deleteNodes, importFiles, replaceMedia, mediaReady, failMedia, retryPreview, updateText, updatePrompt, updateImageModel, updateImageOptions, updateVideoModel, updateVideoMode, updateFirstFrame, updateVideoOptions, updateModelSelection, updateModelParameter, effectivePromptFor, generationInputFor, generateNode, retryVideoStorage, saveUploadedNode, referenceErrorFor, hasLocalMedia, isSubmitting }
}
