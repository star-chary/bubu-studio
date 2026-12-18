<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Background } from '@vue-flow/background'
import { useVueFlow, VueFlow, type NodeDragEvent, type NodeMouseEvent, type XYPosition } from '@vue-flow/core'
import CanvasContextMenu from '../components/CanvasContextMenu.vue'
import { auth } from '../auth/session'
import AccountControl from '../components/AccountControl.vue'
import CanvasAssistant from '../components/CanvasAssistant.vue'
import CanvasToolbar from '../components/CanvasToolbar.vue'
import CanvasTools from '../components/CanvasTools.vue'
import CanvasGroupLayer from '../components/CanvasGroupLayer.vue'
import CanvasGroupActions from '../components/CanvasGroupActions.vue'
import { arrange } from '../canvas/groupLayout'
import { useCanvasGroups } from '../canvas/useCanvasGroups'
import { useCanvasTrackpad } from '../canvas/useCanvasTrackpad'
import MediaNode from '../components/MediaNode.vue'
import TextNode from '../components/TextNode.vue'
import NodeMediaToolbar from '../components/NodeMediaToolbar.vue'
import NodeAlignmentGuides from '../components/NodeAlignmentGuides.vue'
import MediaPreviewDialog from '../components/MediaPreviewDialog.vue'
import NodePromptPanel from '../components/NodePromptPanel.vue'
import ReferenceSelectionBar from '../components/ReferenceSelectionBar.vue'
import TaskHistory from '../components/TaskHistory.vue'
import { useMediaNodes } from '../canvas/useMediaNodes'
import { useNodeReferences } from '../canvas/useNodeReferences'
import { useNodeAlignment } from '../canvas/useNodeAlignment'
import type { MediaKind } from '../canvas/media'
import { mediaSource } from '../canvas/mediaActions'
import { DEFAULT_IMAGE_MODEL, normalizeImageOptions, type ImageModelId } from '../models/imageModels'
import { type VideoModelId } from '../models/videoModels'
import { apimartVideoEnabled } from '../models/apimartVideo'
import { apimartImageCount, apimartImageEnabled, apimartNativeImageBatch } from '../models/apimartImage'
import { INITIAL_VIEWPORT, MAX_ZOOM, MIN_ZOOM } from '../canvas/viewport'
import { credits, quoteGeneration, refreshCredits, type CreditQuote } from '../api/credits'

// 画布和工具栏共享这个实例，位置与缩放只在 Vue Flow 中维护。
const props = defineProps<{ canvasId: string; temporary: boolean }>()
const flowId = `canvas-${props.canvasId}`
const { viewport, zoomIn, zoomOut, setViewport, setCenter, screenToFlowCoordinate, flowToScreenCoordinate, getSelectedNodes, addSelectedNodes, removeSelectedNodes } = useVueFlow(flowId)
const { nodes, session, importNotice, copiedNode, copyNode, pasteNode, createEmptyNode, deleteNodes, importFiles, replaceMedia, mediaReady, failMedia, retryPreview, updateText, updatePrompt, updateImageModel, updateImageOptions, updateVideoModel, updateVideoMode, updateFirstFrame, updateVideoOptions, updateModelSelection, updateModelParameter, effectivePromptFor, generationInputFor, generateNode, retryVideoStorage, saveUploadedNode, referenceErrorFor, hasLocalMedia, isSubmitting } = useMediaNodes(flowId, props.canvasId, props.temporary)
const { title, ready, enabled: persistenceEnabled, loadError, saveError, trackingError, saveState, historyOpen, history, hasMore, historyLoading } = session
const assistantOpen = shallowRef(false)

function setAssistantOpen(open: boolean) {
  if (open) historyOpen.value = false
  assistantOpen.value = open
}

function toggleTaskHistory() {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) assistantOpen.value = false
}

const { targetNode: referenceTarget, isSelecting, selectionKind, feedback, referenceEdges, referencesFor, textReferencesFor, beginSelection, finishSelection, selectReference, removeReference, removeTextReference, candidateState, mentionCandidatesFor, addMentionReference } = useNodeReferences(flowId, session.canvasId)
const { guides: alignmentGuides, start: startAlignment, drag: alignNode, stop: stopAlignment } = useNodeAlignment(flowId,
  computed(() => ready.value && !isSelecting.value && auth.status === 'authenticated'))
const leaving = ref(false)
const leaveError = ref('')
const leaveDialog = ref<HTMLDialogElement | null>(null)
let navigationApproved = false
function protectLocalMedia(event: BeforeUnloadEvent) {
  if (!navigationApproved && (hasLocalMedia() || (props.temporary && nodes.value.length) || isSubmitting())) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => window.addEventListener('beforeunload', protectLocalMedia))
onBeforeUnmount(() => window.removeEventListener('beforeunload', protectLocalMedia))

async function returnHome(discardLocal = false) {
  if (leaving.value) return
  leaveError.value = ''
  if (ready.value && isSubmitting()) { leaveError.value = '正在提交生成任务，请稍后返回首页。'; return }
  if (!discardLocal && (hasLocalMedia() || (props.temporary && nodes.value.length))) {
    leaveDialog.value?.showModal()
    return
  }
  leaving.value = true
  leaveDialog.value?.close()
  try {
    if (ready.value) await session.flush()
    navigationApproved = true
    location.assign('/')
  } catch { leaveError.value = '画布尚未保存，已留在当前页面。请在连接恢复后再试。'; leaving.value = false }
}
async function prepareLogout() {
  if (isSubmitting()) throw new Error('正在提交生成任务，请稍后退出。')
  if (hasLocalMedia() && !window.confirm('有尚未上传的本地素材，退出后无法恢复。仍要退出吗？')) return false
  if (ready.value) await session.flush()
  navigationApproved = true
  return true
}
const activePromptId = ref<string | null>(null)
const activeMediaId = ref<string | null>(null)
const previewNodeId = ref<string | null>(null)
watch(() => auth.status, (status) => {
  if (status !== 'authenticated') {
    activePromptId.value = null
    activeMediaId.value = null
    previewNodeId.value = null
    leaveDialog.value?.close()
  }
})
const activePromptNode = computed(() => nodes.value.find((node) => node.id === activePromptId.value))
const activeMediaNode = computed(() => nodes.value.find((node) => node.id === activeMediaId.value))
const previewNode = computed(() => nodes.value.find((node) => node.id === previewNodeId.value))
const fullscreenSource = computed(() => previewNode.value ? mediaSource(previewNode.value.data) : undefined)
const activeReferences = computed(() => activePromptId.value ? referencesFor(activePromptId.value) : [])
const activeTextReferences = computed(() => activePromptId.value ? textReferencesFor(activePromptId.value) : [])
const referenceKinds = computed<MediaKind[]>(() => referenceTarget.value?.data.kind === 'image' || apimartVideoEnabled(referenceTarget.value?.data.modelSelection) ? ['image'] : ['image', 'video', 'audio'])
const activeCanGenerate = computed(() => {
  const data = activePromptNode.value?.data
  return !!data && data.origin !== 'upload' && (!data.modelSelection || (data.kind === 'video' && apimartVideoEnabled(data.modelSelection)) || (data.kind === 'image' && apimartImageEnabled(data.modelSelection)))
})
const activeInputReady = computed(() => !!activePromptNode.value && !!generationInputFor(activePromptNode.value.id))
const quoteRequest = computed(() => {
  const node = activePromptNode.value
  if (auth.status !== 'authenticated' || !node || node.data.kind === 'audio') return null
  const input = generationInputFor(node.id)
  if (!input) return null
  const kind = node.data.kind
  const count = kind === 'image' ? (node.data.modelSelection ? apimartImageCount(node.data.modelSelection) : normalizeImageOptions(node.data.imageModel ?? DEFAULT_IMAGE_MODEL, node.data.imageOptions).count) : 1
  return { kind, input, count, key: JSON.stringify({ kind, ...input, count }) }
})
const creditQuote = ref<CreditQuote | null>(null)
const quoteMultiplier = computed(() => quoteRequest.value && apimartNativeImageBatch(quoteRequest.value.input) ? 1 : (quoteRequest.value?.count ?? 1))
const totalCreditQuote = computed(() => creditQuote.value ? { ...creditQuote.value, points: creditQuote.value.points * quoteMultiplier.value } : null)
const quoteStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const quoteError = ref('')
let quotedKey = ''
let quoteSequence = 0
let quoteTimer: ReturnType<typeof setTimeout> | undefined
let quoteController: AbortController | undefined
function refreshQuote() {
  const request = quoteRequest.value
  quoteSequence++
  if (quoteTimer) clearTimeout(quoteTimer)
  quoteController?.abort()
  creditQuote.value = null
  quoteError.value = ''
  quotedKey = ''
  if (!request) { quoteStatus.value = 'idle'; return }
  quoteStatus.value = 'loading'
  const sequence = quoteSequence
  quoteTimer = setTimeout(async () => {
    const controller = new AbortController()
    quoteController = controller
    try {
      // 后端按已保存的节点和参考素材校验报价；新建节点必须先落库。
      await session.flush()
      if (sequence !== quoteSequence || controller.signal.aborted) return
      const result = await quoteGeneration(request.kind, request.input, controller.signal)
      if (sequence !== quoteSequence || controller.signal.aborted) return
      creditQuote.value = result
      quotedKey = request.key
      quoteStatus.value = 'ready'
    } catch (cause) {
      if (sequence !== quoteSequence || controller.signal.aborted) return
      quoteStatus.value = 'error'
      quoteError.value = cause instanceof Error ? cause.message : '暂时无法获取积分报价。'
    }
  }, 250)
}
watch(() => quoteRequest.value?.key, refreshQuote, { immediate: true })
watch(saveError, (error, previous) => { if (previous && !error && quoteStatus.value === 'error') refreshQuote() })
onBeforeUnmount(() => { quoteSequence++; if (quoteTimer) clearTimeout(quoteTimer); quoteController?.abort() })
async function generateActiveNode() {
  const node = activePromptNode.value
  const request = quoteRequest.value
  const quote = creditQuote.value
  if (!node || !request || !quote || quoteStatus.value !== 'ready' || quotedKey !== request.key || credits.status !== 'ready' || credits.available === null || credits.available < quote.points * quoteMultiplier.value) return
  await generateNode(node.id, { input: request.input, quote, count: request.count })
  await refreshCredits()
  if (quoteRequest.value?.key === request.key) refreshQuote()
}

function chooseNodeModel(nodeId: string, choice: { provider: 'ark' | 'apimart'; modelId: string }) {
  const node = activePromptNode.value
  if (!node || node.id !== nodeId) return
  if (choice.provider === 'apimart') {
    updateModelSelection(nodeId, choice.modelId)
    return
  }
  // 从目录模型切回 Ark：取消旧报价显示，回到历史 Ark 字段。
  refreshQuote()
  if (node.data.kind === 'video') updateVideoModel(nodeId, choice.modelId as VideoModelId)
  else updateImageModel(nodeId, choice.modelId as ImageModelId)
}
const referenceSources = computed(() => new Set(referenceEdges.value.map((edge) => edge.source)))
function nodeAnchor(node: typeof activePromptNode.value) {
  if (!node) return null
  return {
    ...flowToScreenCoordinate(node.computedPosition),
    width: node.dimensions.width * viewport.value.zoom,
    height: node.dimensions.height * viewport.value.zoom,
  }
}
const promptAnchor = computed(() => nodeAnchor(activePromptNode.value))
const mediaAnchor = computed(() => nodeAnchor(activeMediaNode.value))
const canvasElement = ref<HTMLElement | null>(null)
const contextMenu = ref<{ position: XYPosition; nodeId?: string } | null>(null)
const { membership, groups } = session
const canEdit = computed(() => ready.value && !isSelecting.value && auth.status === 'authenticated')
const grouping = useCanvasGroups(flowId, groups, membership, canEdit, () => {
  closeNodeTools()
  contextMenu.value = null
})
const { active, activeId, targetId, editing, selection, selectionBox, frames, hand, tool, marquee } = grouping
const onTrackpadWheel = useCanvasTrackpad(flowId, hand)
const grouped = computed(() => selection.value.some(n => membership.value[n.id]))
const touchDevice = matchMedia('(pointer: coarse)').matches
const selectionStyle = computed(() => {
  const box = selectionBox.value
  if (!box) return
  const { x, y, zoom } = viewport.value
  return { left: x + box.x * zoom + 'px', top: y + box.y * zoom + 'px', width: box.width * zoom + 'px', height: box.height * zoom + 'px' }
})
function changeTool(mode: 'select' | 'hand') {
  tool.value = mode
  canvasElement.value?.focus({ preventScroll: true })
}
function deleteSelection() {
  const ids = selection.value.map(n => n.id)
  if ((active.value || ids.length > 1) && !window.confirm(`确定删除${active.value ? '分组「' + active.value.group.name + '」及其' : '选中的'} ${ids.length} 个节点？其他节点对这些内容的引用可能失效。`)) return
  activeId.value = ''
  deleteCanvasNodes(ids)
}
const fileInput = ref<HTMLInputElement | null>(null)
const replacementInput = ref<HTMLInputElement | null>(null)
let pendingUploadPosition: XYPosition | null = null
let pendingReplacementId: string | null = null

function openPrompt({ event, node }: NodeMouseEvent) {
  // 播放和进度控件有自己的操作，不把这些点击当成编辑节点。
  if (event.target instanceof Element && event.target.closest('button, input, textarea, a')) return
  // 长按打开菜单后，松手可能产生一次节点点击；不让它立即关闭菜单。
  if (contextMenu.value?.nodeId === node.id) return
  contextMenu.value = null
  if (isSelecting.value) {
    selectReference(node.id)
    return
  }
  if (('shiftKey' in event && event.shiftKey) || (touchDevice && !hand.value)) {
    closeNodeTools()
    return
  }
  if (getSelectedNodes.value.length > 1) addSelectedNodes([node])
  if (node.type === 'text') { closeNodeTools(); return }
  if (node.type !== 'media') return
  canvasElement.value?.focus({ preventScroll: true })
  activeMediaId.value = node.id
  // 上传素材用于预览和参考，只有生成节点打开提示词面板。
  if (node.data.kind === 'audio' || node.data.origin === 'upload') { activePromptId.value = null; return }
  activePromptId.value = node.id
}

function closePrompt() {
  if (!isSelecting.value) activePromptId.value = null
}

function startNodeDrag(event: NodeDragEvent) {
  if (event.nodes.length > 1) closeNodeTools()
  else closePrompt()
  startAlignment(event)
}

function closeNodeTools() {
  if (isSelecting.value) return
  activePromptId.value = null
  activeMediaId.value = null
}

function selectReferences(kind: 'media' | 'text') {
  if (isSelecting.value) {
    finishSelection()
    return
  }
  if (activePromptId.value) beginSelection(activePromptId.value, kind)
}

function returnToNode() {
  const node = referenceTarget.value
  finishSelection()
  if (!node) return
  activePromptId.value = node.id
  activeMediaId.value = node.id
  void setCenter(node.computedPosition.x + node.dimensions.width / 2, node.computedPosition.y + node.dimensions.height / 2, { zoom: viewport.value.zoom })
}

function endSelectionOnEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || !isSelecting.value) return
  event.preventDefault()
  event.stopPropagation()
  finishSelection()
}

onMounted(() => document.addEventListener('keydown', endSelectionOnEscape, true))
onBeforeUnmount(() => document.removeEventListener('keydown', endSelectionOnEscape, true))

function deleteCanvasNodes(ids: string[]) {
  if (!ready.value || auth.status !== 'authenticated' || !ids.length) return
  if (activePromptId.value && ids.includes(activePromptId.value)) activePromptId.value = null
  if (activeMediaId.value && ids.includes(activeMediaId.value)) activeMediaId.value = null
  if (previewNodeId.value && ids.includes(previewNodeId.value)) previewNodeId.value = null
  contextMenu.value = null
  deleteNodes(ids)
  canvasElement.value?.focus({ preventScroll: true })
}

function deleteSelectedNodes(event: KeyboardEvent) {
  if (event.key !== 'Delete' || event.defaultPrevented || event.isComposing || event.repeat
    || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || isSelecting.value
    || document.querySelector('dialog[open]')) return
  const target = event.target
  if (target instanceof Element && (target.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="dialog"]')
    || (target.closest('button, a') && !target.closest('.canvas-context-menu')))) return
  if (!selection.value.length || !canEdit.value) return
  event.preventDefault()
  deleteSelection()
}

onMounted(() => document.addEventListener('keydown', deleteSelectedNodes))
onBeforeUnmount(() => document.removeEventListener('keydown', deleteSelectedNodes))

function addNode(kind: Exclude<MediaKind, 'audio'> | 'text') {
  if (!contextMenu.value || contextMenu.value.nodeId) return
  createEmptyNode(kind, screenToFlowCoordinate(contextMenu.value.position))
  contextMenu.value = null
}

function copyContextNode(keepReferences: boolean) {
  if (!contextMenu.value?.nodeId) return
  copyNode(contextMenu.value.nodeId, keepReferences)
  contextMenu.value = null
  canvasElement.value?.focus({ preventScroll: true })
}

function pasteContextNode() {
  if (!contextMenu.value || contextMenu.value.nodeId || !copiedNode.value) return
  pasteNode(screenToFlowCoordinate(contextMenu.value.position))
  contextMenu.value = null
  canvasElement.value?.focus({ preventScroll: true })
}

function chooseFiles() {
  if (!contextMenu.value || contextMenu.value.nodeId || !fileInput.value) return
  // 打开文件选择器前保存画布坐标，异步选完文件仍落在原来的创建位置。
  pendingUploadPosition = screenToFlowCoordinate(contextMenu.value.position)
  contextMenu.value = null
  fileInput.value.value = ''
  fileInput.value.click()
}

function filesSelected(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  if (pendingUploadPosition && input.files?.length) {
    importFiles(Array.from(input.files), pendingUploadPosition)
  }
  pendingUploadPosition = null
  input.value = ''
}

function chooseReplacement(id: string) {
  const node = nodes.value.find((item) => item.id === id)
  const input = replacementInput.value
  if (!node || node.type !== 'media' || node.data.origin !== 'upload' || !input) return
  pendingReplacementId = id
  input.accept = node.data.kind === 'image' ? 'image/*' : node.data.kind === 'video' ? 'video/*' : 'audio/mpeg,audio/wav,.mp3,.wav'
  input.value = ''
  input.click()
}

function replacementSelected(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const id = pendingReplacementId
  const file = input.files?.[0]
  pendingReplacementId = null
  input.value = ''
  if (id && file) void replaceMedia(id, file)
}

function showCanvasMenu(position: XYPosition) {
  if (isSelecting.value || !ready.value) return
  activeId.value = ''
  activePromptId.value = null
  activeMediaId.value = null
  removeSelectedNodes(getSelectedNodes.value)
  contextMenu.value = { position }
}

function openContextMenu(event: MouseEvent) {
  event.preventDefault()
  showCanvasMenu({ x: event.clientX, y: event.clientY })
}

function showNodeMenu(nodeId: string, position: XYPosition) {
  const node = nodes.value.find((item) => item.id === nodeId)
  if (isSelecting.value || !ready.value || auth.status !== 'authenticated' || (node?.type !== 'media' && node?.type !== 'text')) return
  activePromptId.value = null
  activeMediaId.value = null
  activeId.value = ''
  if (!node.selected) addSelectedNodes([node])
  contextMenu.value = { nodeId, position }
}

let longPress: { pointerId: number; position: XYPosition; timer: ReturnType<typeof setTimeout> } | null = null
function cancelCanvasLongPress() {
  if (longPress) clearTimeout(longPress.timer)
  longPress = null
}

function startCanvasLongPress(event: PointerEvent) {
  if (event.pointerType !== 'touch') return
  if (longPress) { cancelCanvasLongPress(); return }
  if (!event.isPrimary || !(event.target instanceof Element)
    || isSelecting.value || !ready.value || auth.status !== 'authenticated') return
  // 只响应画布空白和节点，播放、进度等控件保持原有操作。
  if (event.target.closest('button, input, textarea, select, a, [contenteditable], .nodrag')) return
  const nodeId = event.target.closest('.vue-flow__node')?.getAttribute('data-id')
  if (!nodeId && !event.target.classList.contains('vue-flow__pane')) return
  const position = { x: event.clientX, y: event.clientY }
  const timer = setTimeout(() => {
    longPress = null
    if (nodeId) showNodeMenu(nodeId, position)
    else showCanvasMenu(position)
  }, 500)
  longPress = { pointerId: event.pointerId, position, timer }
}

function moveCanvasLongPress(event: PointerEvent) {
  if (!longPress || event.pointerId !== longPress.pointerId) return
  if (Math.hypot(event.clientX - longPress.position.x, event.clientY - longPress.position.y) > 10) cancelCanvasLongPress()
}

function endCanvasLongPress(event: PointerEvent) {
  if (event.pointerId === longPress?.pointerId) cancelCanvasLongPress()
}

onMounted(() => window.addEventListener('blur', cancelCanvasLongPress))
onBeforeUnmount(() => { window.removeEventListener('blur', cancelCanvasLongPress); cancelCanvasLongPress() })

function openNodeContextMenu({ event, node }: NodeMouseEvent) {
  if (!(event instanceof MouseEvent)) return
  if (event.target instanceof Element && event.target.closest('textarea, input, [contenteditable]')) return
  event.preventDefault()
  event.stopPropagation()
  showNodeMenu(node.id, { x: event.clientX, y: event.clientY })
}

function resetViewport() {
  void setViewport({ ...INITIAL_VIEWPORT })
}
</script>

<template>
  <main ref="canvasElement" class="canvas-page" :data-save-state="saveState" :class="{ 'is-assistant-open': assistantOpen, 'select-mode': !hand }" :style="{ '--canvas-inverse-zoom': 1 / viewport.zoom }" tabindex="-1" aria-label="Bubu 画布" aria-describedby="canvas-instructions"
    @pointerdown.capture="startCanvasLongPress($event); grouping.pointerDown($event)"
    @pointermove.capture="moveCanvasLongPress($event); grouping.pointerMove($event)"
    @pointerup.capture="endCanvasLongPress($event); grouping.pointerUp($event)"
    @pointercancel.capture="endCanvasLongPress($event); grouping.cancel()" @click.capture="grouping.captureClick">
    <VueFlow
      :id="flowId"
      class="canvas-flow"
      :edges="referenceEdges"
      :nodes-connectable="false"
      :nodes-draggable="canEdit && (!hand || touchDevice)"
      :node-drag-threshold="0"
      :default-viewport="INITIAL_VIEWPORT"
      :min-zoom="MIN_ZOOM"
      :max-zoom="MAX_ZOOM"
      :pan-on-drag="hand ? true : [1]"
      :pan-activation-key-code="null"
      :pan-on-scroll="false"
      :zoom-on-scroll="true"
      :zoom-on-pinch="true"
      :zoom-on-double-click="false"
      :selection-key-code="null"
      :multi-selection-key-code="isSelecting ? null : 'Shift'"
      :delete-key-code="null"
      :prevent-scrolling="true"
      :disable-keyboard-a11y="true"
      @wheel.capture="onTrackpadWheel"
      @pane-context-menu="openContextMenu"
      @node-context-menu="openNodeContextMenu"
      @node-click="openPrompt"
      @node-drag-start="startNodeDrag"
      @node-drag="alignNode($event); grouping.dragOver($event)"
      @node-drag-stop="stopAlignment(); grouping.drop($event)"
      @pane-click="closeNodeTools"
    >
      <Background :gap="24" :size="1" pattern-color="#393c43" />
      <template #zoom-pane>
        <CanvasGroupLayer :frames="frames" :active="activeId" :editing="editing" :target="targetId" :hand="hand" :zoom="viewport.zoom"
          @down="grouping.groupDown" @select="grouping.activate" @edit="editing = $event" @rename="grouping.rename" />
      </template>
      <template #node-media="{ id, data, selected }">
        <MediaNode :key="`${data.url ?? ''}:${data.previewAttempt ?? 0}`" :data="data" :selected="activePromptId ? activePromptId === id : selected" :previewing="previewNodeId === id" :reference-state="candidateState(id)" :has-references="!!data.referenceIds?.length || !!data.textReferenceIds?.length" :is-reference-source="referenceSources.has(id)" :can-replace="auth.status === 'authenticated' && !isSelecting && data.origin === 'upload' && !!(data.url || data.asset)" :replace-disabled="!!data.replacing || !!data.replacementUncertain || data.storage?.status === 'saving' || !!data.copySourceKey" @loaded="mediaReady(id, $event)" @failed="failMedia(id)" @retry-save="saveUploadedNode(id)" @retry-preview="retryPreview(id)" @replace="chooseReplacement(id)" />
      </template>
      <template #node-text="{ id, data, selected }">
        <TextNode :data="data" :selected="selected" :disabled="auth.status !== 'authenticated'" :reference-state="candidateState(id)" :is-reference-source="referenceSources.has(id)" @activate="closeNodeTools" @update:text="updateText(id, $event)" />
      </template>
    </VueFlow>
    <div v-if="marquee" class="marquee" :style="{ left: marquee.x + 'px', top: marquee.y + 'px', width: marquee.width + 'px', height: marquee.height + 'px' }"></div>
    <div v-if="selectionBox && !active && !marquee" class="multi-border" :style="selectionStyle"></div>
    <CanvasGroupActions v-if="selectionBox && canEdit && !marquee && !editing && !contextMenu" :flow-id="flowId" :box="selectionBox"
      :count="selection.length" :group="active?.group" :groups="groups" :grouped="grouped" @create="grouping.create" @assign="grouping.assign"
      @edit="editing = activeId" @color="active && (active.group.color = $event)" @layout="arrange(selection, $event)" @remove="deleteSelection" />
    <NodeAlignmentGuides :guides="alignmentGuides" :viewport="viewport" />

    <!-- 固定界面与可变换画布分层，工具栏不会跟随视口缩放或触发拖动。 -->
    <header class="canvas-header">
      <button class="home-button" type="button" aria-label="返回首页" :disabled="leaving" @click="returnHome()">
        <img class="brand-mark" src="/favicon.svg?v=bubu-2" alt="" width="38" height="38" />
        <span class="canvas-brand-name">Bubu</span>
        <span class="canvas-home-label"><span aria-hidden="true">‹</span> 首页</span>
      </button>
      <span class="header-divider" aria-hidden="true"></span>
      <h1 :title="title">{{ title }}</h1>
      <button v-if="persistenceEnabled" class="history-button" type="button" :aria-expanded="historyOpen" @pointerdown.stop @click="toggleTaskHistory">任务记录</button>
      <AccountControl :before-logout="prepareLogout" />
    </header>
    <div v-if="!ready" class="restore-overlay" role="status">
      <p>{{ loadError || '正在恢复画布…' }}</p>
      <button v-if="loadError" type="button" @click="session.initialize()">重新连接</button>
      <button v-if="loadError" type="button" @click="returnHome()">返回首页</button>
    </div>
    <p v-if="leaveError || saveError || trackingError" class="persistence-notice" role="alert">{{ leaveError || saveError || trackingError }}</p>
    <dialog ref="leaveDialog" class="leave-dialog" aria-labelledby="leave-title">
      <h2 id="leave-title">还有内容未保存</h2>
      <p>{{ temporary ? '临时画布的内容在离开后不会保留。' : '部分本地素材尚未上传成功。返回首页会停止上传，下次打开需要重新上传这些素材。' }}</p>
      <div><button type="button" @click="leaveDialog?.close()">继续编辑</button><button type="button" @click="returnHome(true)">仍然返回首页</button></div>
    </dialog>
    <TaskHistory v-if="historyOpen && auth.status === 'authenticated'" :tasks="history" :has-more="hasMore" :loading="historyLoading" :error="trackingError" @close="historyOpen = false" @retry-storage="retryVideoStorage($event)" @refresh="session.loadHistory()" @more="session.loadHistory(true)" />

    <div v-if="!nodes.length" class="empty-guide" aria-hidden="true">
      <svg class="frame-mark" viewBox="0 0 64 64" fill="none">
        <path d="M22 10H10v12m32-12h12v12M10 42v12h12m32-12v12H42" />
        <path class="frame-cross" d="M26 32h12m-6-6v12" />
      </svg>
      <p class="empty-title">添加第一个节点</p>
      <p class="empty-description">右键或长按空白处，上传素材或添加节点</p>
    </div>

    <p class="gesture-hint" id="canvas-instructions">
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="5" y="2" width="10" height="16" rx="5" />
        <path d="M10 5v4" />
      </svg>
      <span class="mouse-gesture-hint">{{ hand ? '拖动画布' : '拖动框选 · 按住空格平移' }}<span class="hint-separator">·</span>滚轮缩放</span>
      <span class="touch-gesture-hint">{{ hand ? '单指拖动 · 双指缩放' : '拖动框选' }}<span class="hint-separator">·</span>长按空白处或节点打开菜单</span>
    </p>

    <CanvasToolbar
      :zoom="viewport.zoom"
      @zoom-in="zoomIn()"
      @zoom-out="zoomOut()"
      @reset="resetViewport"
    />
    <CanvasTools v-if="ready" :flow-id="flowId" :hand="hand" :locked="isSelecting" @change="changeTool" />
    <ReferenceSelectionBar
      v-if="referenceTarget"
      :allowed-kinds="referenceKinds"
      :count="selectionKind === 'text' ? activeTextReferences.length : activeReferences.length"
      :text-only="selectionKind === 'text'"
      :feedback="feedback"
      @return-to-node="returnToNode"
      @close="finishSelection"
    />
    <NodeMediaToolbar
      v-if="activeMediaNode && mediaAnchor && !isSelecting && !contextMenu && auth.status === 'authenticated'"
      :key="activeMediaNode.id"
      :data="activeMediaNode.data"
      :anchor="mediaAnchor"
      @preview="previewNodeId = activeMediaNode.id"
    />
    <MediaPreviewDialog
      v-if="previewNode && fullscreenSource && auth.status === 'authenticated'"
      :key="`${previewNode.id}:${fullscreenSource}`"
      :name="previewNode.data.name"
      :kind="previewNode.data.kind"
      :url="fullscreenSource"
      @close="previewNodeId = null"
    />
    <NodePromptPanel
      v-if="activePromptNode && promptAnchor && auth.status === 'authenticated'"
      :node-id="activePromptNode.id"
      :node-name="activePromptNode.data.name"
      :kind="activePromptNode.data.kind"
      :anchor="promptAnchor"
      :model-value="activePromptNode.data.prompt ?? ''"
      :effective-prompt="effectivePromptFor(activePromptNode.id)"
      :prompt-parts="activePromptNode.data.promptParts"
      :candidates="mentionCandidatesFor(activePromptNode.id)"
      :add-reference="(sourceId) => addMentionReference(activePromptNode!.id, sourceId)"
      :video-options="activePromptNode.data.videoOptions"
      :video-model="activePromptNode.data.videoModel"
      :video-mode="activePromptNode.data.videoMode"
      :first-frame-id="activePromptNode.data.firstFrameId"
      :image-model="activePromptNode.data.imageModel ?? DEFAULT_IMAGE_MODEL"
      :image-options="activePromptNode.data.imageOptions"
      :model-selection="activePromptNode.data.modelSelection"
      :references="activeReferences"
      :text-references="activeTextReferences"
      :selecting-references="isSelecting"
      :selection-kind="selectionKind"
      :can-generate="activeCanGenerate"
      :input-ready="activeInputReady"
      :editable="activePromptNode.data.origin !== 'upload'"
      :generation="activePromptNode.data.generation"
      :media-loading="activePromptNode.data.status === 'loading'"
      :reference-error="referenceErrorFor(activePromptNode.id)"
      :persistence-enabled="persistenceEnabled"
      :credits-available="credits.available"
      :credits-reserved="credits.reserved"
      :credits-status="credits.status"
      :credits-error="credits.error"
      :credit-quote="totalCreditQuote"
      :quote-status="quoteStatus"
      :quote-error="quoteError"
      @update:prompt-parts="updatePrompt(activePromptNode.id, $event)"
      @update:video-options="updateVideoOptions(activePromptNode.id, $event)"
      @update:video-model="updateVideoModel(activePromptNode.id, $event)"
      @update:video-mode="updateVideoMode(activePromptNode.id, $event)"
      @update:first-frame="updateFirstFrame(activePromptNode.id, $event)"
      @update:image-model="updateImageModel(activePromptNode.id, $event)"
      @update:image-options="updateImageOptions(activePromptNode.id, $event)"
      @choose-model="chooseNodeModel(activePromptNode!.id, $event)"
      @update:parameter="(key, value) => updateModelParameter(activePromptNode!.id, key, value)"
      @select-references="selectReferences('media')"
      @select-text-references="selectReferences('text')"
      @remove-reference="removeReference(activePromptNode.id, $event)"
      @remove-text-reference="removeTextReference(activePromptNode.id, $event)"
      @generate="generateActiveNode"
      @retry-quote="refreshQuote"
      @retry-storage="activePromptNode.data.generation?.taskId && retryVideoStorage(activePromptNode.data.generation.taskId)"
      @close="closePrompt"
    />
    <CanvasContextMenu
      v-if="contextMenu && auth.status === 'authenticated'"
      :position="contextMenu.position"
      :target="contextMenu.nodeId ? 'node' : 'canvas'"
      :can-paste="!!copiedNode"
      :groups="groups" :grouped="grouped" :multiple="selection.length > 1"
      @create-group="grouping.create" @assign="grouping.assign"
      @close="contextMenu = null"
      @upload="chooseFiles"
      @add-node="addNode"
      @copy-node="copyContextNode"
      @paste="pasteContextNode"
      @delete-node="deleteSelection"
    />
    <input ref="fileInput" class="local-file-input" type="file" accept="image/*,video/*,audio/mpeg,audio/wav,.mp3,.wav" multiple aria-label="选择本地图片、视频或音频" @change="filesSelected" @cancel="pendingUploadPosition = null" />
    <input ref="replacementInput" class="local-file-input" type="file" aria-label="选择替换素材" @change="replacementSelected" @cancel="pendingReplacementId = null" />
    <div v-if="importNotice" class="import-notice" role="alert">
      <span>{{ importNotice }}</span>
      <button type="button" aria-label="关闭提示" @click="importNotice = ''">×</button>
    </div>
    <CanvasAssistant v-if="ready" :open="assistantOpen" @update:open="setAssistantOpen" />
  </main>
</template>

<style scoped>
.canvas-page {
  --group-gray: #c1c6bc;
  --group-blue: #8abbff;
  --group-indigo: #8892fa;
  --group-yellow: #f4db79;
  --group-pink: #f3a1cf;
  --group-green: #a9dc90;
  --group-purple: #c4a4fa;
  --group-red: #fc9797;
  --group-teal: #7fdacc;
  --group-orange: #fabb84;
  --canvas-assistant-width: clamp(336px, 32vw, 436px);
  --canvas-assistant-right: max(18px, env(safe-area-inset-right, 0px));
}
.canvas-flow { isolation: isolate; }
.select-mode :deep(.vue-flow__pane) { cursor: default; }
.marquee, .multi-border { position: absolute; border: 1px solid var(--color-accent); pointer-events: none; }
.marquee { background: color-mix(in srgb, var(--color-accent) 12%, transparent); }
.multi-border { border-style: dashed; border-radius: 8px; }
.gesture-hint { left: 192px; bottom: max(38px, calc(env(safe-area-inset-bottom) + 14px)); }
@media (max-width: 850px) { .gesture-hint { display: none; } }
@media (pointer: coarse) and (max-width: 850px) {
  .canvas-page:has(.empty-guide):not(:has(.canvas-minimap)) .gesture-hint { display: flex; left: 50%; transform: translateX(-50%); bottom: 88px; font-size: 10px; }
}
@media (max-width: 700px) {
  .canvas-toolbar { right: 10px; transform: none; }
  .canvas-toolbar :deep(.reset-button span) { display: none; }
}
@media (max-width: 365px) {
  .canvas-toolbar :deep(.zoom-value) { width: 40px; }
  .canvas-toolbar :deep(.toolbar-divider) { display: none; }
  .canvas-toolbar :deep(button) { width: 30px; }
}
@media (min-width: 761px) {
  .canvas-page.is-assistant-open {
    --canvas-assistant-reserved: calc(var(--canvas-assistant-width) + var(--canvas-assistant-right) + 12px);
  }
  .is-assistant-open .canvas-flow,
  .is-assistant-open .node-alignment-guides { width: calc(100% - var(--canvas-assistant-reserved)); }
  .is-assistant-open .canvas-toolbar { right: calc(28px + var(--canvas-assistant-reserved)); }
  .is-assistant-open .empty-guide { left: calc((100% - var(--canvas-assistant-reserved)) / 2); }
}
.canvas-header { right: 340px; z-index: 30; }
@media (max-width: 860px) { .canvas-header { top: 70px; right: 24px; } }
@media (max-width: 600px) { .canvas-header { right: 18px; } }
.canvas-header h1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home-button { display: flex; align-items: center; gap: 9px; padding: 0; border: 0; background: none; color: #cad0db; font-size: 13px; cursor: pointer; pointer-events: auto; flex: none; }
.home-button > span:first-child { font-size: 26px; }
.home-button:hover { color: #fff; }
.leave-dialog { max-width: min(440px, calc(100% - 32px)); border: 1px solid #515762; border-radius: 12px; background: #26282b; color: #eeeef0; padding: 24px; }
.leave-dialog::backdrop { background: #000a; }
.leave-dialog h2 { font-size: 18px; font-weight: 500; margin-top: 0; }
.leave-dialog p { color: #bfc5d1; font-size: 14px; line-height: 1.8; }
.leave-dialog > div { display: flex; justify-content: flex-end; gap: 12px; margin-top: 22px; }
.leave-dialog button { padding: 9px 12px; border-radius: 6px; border: 1px solid #535b69; color: #eeeef0; background: #323740; cursor: pointer; }
.restore-overlay button + button { margin-top: 12px; }
.restore-overlay button { background: #30343c; border: 1px solid #525762; color: #e0e4eb; border-radius: 7px; padding: 7px 12px; cursor: pointer; }
.restore-overlay { position: absolute; inset: 0; z-index: 50; display: flex; flex-direction: column; justify-content: center; align-items: center; background: #17191feb; color: #dadfe9; padding: 24px; text-align: center; }
.persistence-notice { position: absolute; z-index: 25; top: 64px; right: 24px; max-width: min(550px, calc(100% - 48px)); padding: 10px 14px; border-radius: 8px; background: #3b2e25; color: #e9cbb6; font-size: 12px; }
@media (max-width: 520px) { .persistence-notice { top: 100px; } }
.local-file-input { display: none; }
.import-notice { position: absolute; z-index: 30; top: 82px; left: 50%; transform: translateX(-50%); display: flex; align-items: flex-start; gap: 16px; width: max-content; max-width: min(560px, calc(100% - 32px)); padding: 12px 16px; border: 1px solid #65513e; border-radius: 10px; background: #302b26; color: #e9d3b5; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.import-notice button { flex: none; border: 0; padding: 0 3px; background: transparent; color: inherit; cursor: pointer; font-size: 20px; line-height: 1; }
</style>
