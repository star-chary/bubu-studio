<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { MediaKind, MediaNodeData, MediaReference, NodeProvider } from '../canvas/media'
import ImageGenerationControls from './ImageGenerationControls.vue'
import VideoGenerationControls from './VideoGenerationControls.vue'
import { DEFAULT_IMAGE_MODEL, normalizeImageOptions, type ImageModelId, type ImageOptions } from '../models/imageModels'
import { VIDEO_MODEL, normalizeVideoOptions, videoModelDefinition, type VideoMode, type VideoModelId, type VideoOptions } from '../models/videoModels'
import PromptEditor from './PromptEditor.vue'
import { generationStatusLabel } from '../canvas/generationStatus'
import { draftParts, hasPromptReferences, type GenerationPrompt, type MentionCandidate, type PromptPart } from '../canvas/prompt'
import { usePromptOptimization } from '../canvas/usePromptOptimization'
import { apimartReferenceSummary } from '../canvas/videoReferences'
import { type ModelSelection } from '../models/modelCatalog'
import { catalogModelFor } from '../models/staticModelCatalog'
import { apimartVideoEnabled } from '../models/apimartVideo'
import { apimartVideoDefinition, apimartVideoModes, compatibleVideoMode } from '../models/apimartVideoDefinitions'
import type { CreditQuote } from '../api/credits'
import type { TextReference } from '../canvas/textNode'

const props = defineProps<{
  nodeId: string
  nodeName: string
  kind: MediaKind
  modelValue: string
  effectivePrompt: GenerationPrompt
  promptParts?: PromptPart[]
  candidates: MentionCandidate[]
  addReference: (id: string) => string
  videoOptions?: VideoOptions
  videoModel?: VideoModelId
  videoMode?: VideoMode
  firstFrameId?: string
  imageModel?: ImageModelId
  imageOptions?: ImageOptions
  modelSelection?: ModelSelection
  references: MediaReference[]
  textReferences: TextReference[]
  selectingReferences: boolean
  selectionKind: 'media' | 'text'
  canGenerate: boolean
  inputReady: boolean
  editable: boolean
  generation?: MediaNodeData['generation']
  mediaLoading: boolean
  referenceError: string
  persistenceEnabled: boolean
  creditsAvailable: number | null
  creditsReserved: number | null
  creditsStatus: 'idle' | 'loading' | 'ready' | 'error'
  creditsError: string
  creditQuote: CreditQuote | null
  quoteStatus: 'idle' | 'loading' | 'ready' | 'error'
  quoteError: string
  anchor: { x: number; y: number; width: number; height: number }
}>()
const emit = defineEmits<{
  'update:promptParts': [value: PromptPart[]]
  'update:imageModel': [value: ImageModelId]
  'update:imageOptions': [value: ImageOptions]
  'choose-model': [value: { provider: 'ark' | 'apimart'; modelId: string }]
  'update:parameter': [key: string, value: unknown]
  close: []
  selectReferences: []
  selectTextReferences: []
  removeReference: [sourceId: string]
  removeTextReference: [sourceId: string]
  generate: []
  retryStorage: []
  retryQuote: []
  'update:videoModel': [value: VideoModelId]
  'update:videoMode': [value: VideoMode]
  'update:firstFrame': [sourceId: string]
  'update:videoOptions': [value: VideoOptions]
}>()
const panel = ref<HTMLElement | null>(null)
const input = ref<InstanceType<typeof PromptEditor> | null>(null)
const videoControls = ref<InstanceType<typeof VideoGenerationControls> | null>(null)
const imageControls = ref<InstanceType<typeof ImageGenerationControls> | null>(null)
const image = computed(() => normalizeImageOptions(props.imageModel ?? DEFAULT_IMAGE_MODEL, props.imageOptions))
const expanded = ref(false)
const windowSize = ref({ width: window.innerWidth, height: window.innerHeight })
const title = computed(() => `${props.kind === 'image' ? '图片' : '视频'}提示词`)

// 节点供应商：目录草稿（apimart）、未选择（none）或历史 Ark（ark）。
const provider = computed<NodeProvider>(() => (props.modelSelection ? (props.modelSelection.modelId ? 'apimart' : 'none') : 'ark'))
const apimartModel = computed(() => (provider.value === 'apimart' ? catalogModelFor(props.modelSelection!.modelId, props.kind as 'image' | 'video', props.modelSelection!.parameters, selectedVideoMode.value) : undefined))
const apimartVideo = computed(() => props.kind === 'video' && apimartVideoEnabled(props.modelSelection))
const apimartImage = computed(() => props.kind === 'image' && provider.value === 'apimart' && apimartModel.value?.generationEnabled === true)
const textVideo = computed(() => props.kind === 'video' && (provider.value === 'ark' || apimartVideo.value) && selectedVideoMode.value === 'text')

const generating = computed(() => props.generation?.status === 'generating')
const promptLength = computed(() => props.effectivePrompt.length)
const promptLimit = computed(() => props.effectivePrompt.limit)
const promptTooLong = computed(() => promptLimit.value !== undefined && promptLength.value > promptLimit.value)
const hasMentions = computed(() => hasPromptReferences(props.promptParts))
const mentionError = computed(() => textVideo.value ? '' : props.promptParts?.some((part) => part.type === 'reference' && !props.candidates.some((c) => c.id === part.nodeId && c.selected && !c.error)) ? '提示词中的素材标签已失效，请重新选择参考素材' : '')
const selectedVideoModel = computed(() => props.videoModel ?? VIDEO_MODEL)
const selectedVideoMode = computed(() => compatibleVideoMode(props.videoMode ?? 'reference', provider.value === 'apimart' ? apimartVideoModes(props.modelSelection?.modelId) : ['text', 'reference']) ?? 'reference')
const imageVideo = computed(() => props.kind === 'video' && selectedVideoMode.value === 'image')
const optimizationDraft = computed(() => {
  if (!props.editable || props.kind === 'audio') return null
  const prefix = props.textReferences.map((reference) => reference.text).filter((text) => text.trim()).join('\n\n').trimStart()
  return {
    nodeId: props.nodeId,
    kind: props.kind,
    parts: draftParts({ prompt: props.modelValue, promptParts: props.promptParts }),
    labels: props.effectivePrompt.labels,
    maxCharacters: promptLimit.value === undefined ? undefined : promptLimit.value - (prefix ? [...prefix].length + 2 : 0),
    referenceIds: props.references.map((reference) => reference.id),
    videoMode: props.kind === 'video' ? selectedVideoMode.value : undefined,
    firstFrameId: props.firstFrameId,
    selectingReferences: props.selectingReferences,
  }
})
const { optimizing, canOptimize, optimizationFeedback, optimizePrompt, undoOptimization } = usePromptOptimization(optimizationDraft, input)
const videoDefinition = computed(() => videoModelDefinition(selectedVideoModel.value))
const video = computed(() => normalizeVideoOptions(selectedVideoModel.value, props.videoOptions))
const insufficientCredits = computed(() => !!props.creditQuote && props.creditsAvailable !== null && props.creditsAvailable < props.creditQuote.points)
const generateDisabled = computed(() => {
  if (!props.canGenerate || mentionError.value || generating.value || props.mediaLoading || props.selectingReferences || props.referenceError || promptTooLong.value || !props.persistenceEnabled) return true
  if ((props.kind === 'image' || textVideo.value || apimartVideo.value) && !promptLength.value) return true
  if (apimartVideo.value && selectedVideoMode.value === 'reference' && !props.references.length) return true
  return !props.inputReady || props.quoteStatus !== 'ready' || !props.creditQuote || props.creditsStatus !== 'ready' || insufficientCredits.value
})
const creditHint = computed(() => {
  if (!props.persistenceEnabled) return '请先使用已保存画布，才能生成并使用测试积分。'
  if (props.quoteStatus === 'error') return `无法获取报价：${props.quoteError}`
  if (props.quoteStatus === 'loading') return '正在计算本次积分…'
  if (!props.creditQuote) return '填写有效内容后显示本次积分。'
  if (props.creditsStatus === 'error') return `无法读取余额：${props.creditsError}`
  if (props.creditsStatus !== 'ready') return `本次需要 ${props.creditQuote.points} 积分 · 正在读取余额…`
  return `本次需要 ${props.creditQuote.points} 积分 · 可用 ${props.creditsAvailable} · 冻结 ${props.creditsReserved}${insufficientCredits.value ? ' · 积分不足，无法生成' : ''}`
})
const creditAmount = computed(() => props.quoteStatus === 'ready' && props.creditQuote ? String(props.creditQuote.points) : props.quoteStatus === 'loading' ? '…' : '—')
const creditNotice = computed(() => {
  if (!props.persistenceEnabled) return '请先使用已保存画布'
  if (props.quoteStatus === 'error') return '报价获取失败'
  if (props.creditsStatus === 'error') return '余额读取失败'
  if (insufficientCredits.value) return '积分不足'
  return ''
})
const generateLabel = computed(() => generating.value ? generationStatusLabel(props.generation) : props.mediaLoading ? '加载中…' : props.kind === 'image' ? '生成图片' : '生成视频')
const referenceSummary = computed(() => {
  const max = videoDefinition.value.maxReferences
  return `图片 ${props.references.filter((r) => r.kind === 'image').length}/${max.image} · 视频 ${props.references.filter((r) => r.kind === 'video').length}/${max.video} · 音频 ${props.references.filter((r) => r.kind === 'audio').length}/${max.audio}`
})
// 目录节点的参考素材说明来自选中模型的能力信息，缺失时说明尚未提供。
const apimartReferenceHint = computed(() => apimartVideoDefinition(props.modelSelection?.modelId)?.motionControl
  ? '1 张人物图 + 1 段 3～30 秒动作视频 · 输出时长跟随视频 · 保留原声'
  : apimartReferenceSummary(apimartModel.value))

const layout = computed(() => {
  const margin = 16
  const width = Math.min(expanded.value ? 840 : 660, windowSize.value.width - margin * 2)
  const videoHeight = (windowSize.value.width <= 600 ? 306 : 242) + (props.references.length ? 70 : 0)
  const imageHeight = (props.references.length ? 282 : 222) + (windowSize.value.width <= 600 ? 38 : 0)
  const baseHeight = (props.kind === 'video' ? videoHeight + 28 : imageHeight) + (props.textReferences.length ? 40 : 0) + (optimizationFeedback.value ? 28 : 0)
  const maxX = windowSize.value.width - width - margin
  const below = props.anchor.y + props.anchor.height + 12
  // 放大时优先使用节点下方的可见空间，至少保留基础高度。
  const expandedHeight = Math.min(468, Math.max(baseHeight, windowSize.value.height - below - margin))
  const height = Math.min(expanded.value ? expandedHeight : baseHeight, windowSize.value.height - margin * 2)
  const x = props.anchor.x + (props.anchor.width - width) / 2
  return {
    left: `${Math.max(margin, Math.min(x, maxX))}px`,
    // 始终跟在节点下方；基础高度放不下时允许底部裁切，不移动画布。
    top: `${below}px`,
    width: `${width}px`,
    height: `${height}px`,
  }
})

watch(() => props.nodeId, () => {
  expanded.value = false
  // 点击节点先保留画布焦点以支持 Delete；点击输入区后才进入文字编辑。
}, { immediate: true })

watch(() => props.selectingReferences, async (selecting) => {
  // 进入选择时收起放大的编辑器，让画布素材可见。
  if (selecting) {
    input.value?.closeMenu()
    videoControls.value?.close()
    imageControls.value?.close()
    expanded.value = false
    return
  }
  // 来源节点和移除按钮都可能夺走焦点，返回编辑时恢复键盘操作。
  await nextTick()
  input.value?.focus()
})

async function toggleExpanded() {
  const selection = input.value?.capture()
  input.value?.closeMenu()
  videoControls.value?.close()
  imageControls.value?.close()
  expanded.value = !expanded.value
  await nextTick()
  input.value?.focus()
  if (selection) input.value?.restore(selection)
}

function closeOnOutside(event: PointerEvent) {
  if (props.selectingReferences) return
  if (event.target instanceof Element && event.target.closest('[data-node-tools], [data-media-preview]')) return
  if (event.target instanceof Node && !panel.value?.contains(event.target)) emit('close')
}

function handleKeydown(event: KeyboardEvent) {
  // Esc 先交给中文输入法处理正在组词的内容。
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault()
    emit('close')
  }
}

function resize() {
  windowSize.value = { width: window.innerWidth, height: window.innerHeight }
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnOutside, true)
  window.addEventListener('resize', resize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOnOutside, true)
  window.removeEventListener('resize', resize)
})
</script>

<template>
  <section
    ref="panel"
    class="node-prompt-panel"
    :class="{ 'is-expanded': expanded, 'is-video': kind === 'video', 'is-selecting': selectingReferences }"
    :style="layout"
    role="dialog"
    aria-labelledby="node-prompt-title"
    @pointerdown.stop
    @mousedown.stop
    @wheel.stop
    @keydown.stop="handleKeydown"
  >
    <header class="prompt-panel-header">
      <h2 id="node-prompt-title" class="prompt-accessible-title">{{ title }}</h2>
      <button class="prompt-reference-button" :class="{ 'is-active': selectingReferences && selectionKind === 'media' }" type="button" :aria-pressed="selectingReferences && selectionKind === 'media'" :disabled="textVideo" :title="textVideo ? '切换到全能参考后添加素材' : '添加参考素材'" @click="emit('selectReferences')">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
        参考
      </button>
      <button class="prompt-reference-button" :class="{ 'is-active': selectingReferences && selectionKind === 'text' }" type="button" :aria-pressed="selectingReferences && selectionKind === 'text'" title="连接文本节点作为提示词" @click="emit('selectTextReferences')">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
        文本
      </button>
      <span class="prompt-node-label" :title="nodeName">
        <svg v-if="kind === 'image'" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="3" y="3" width="14" height="14" rx="2" />
          <path d="m3 13 4-5 6 6 2-2 2 2" />
          <circle cx="13" cy="7" r="1" />
        </svg>
        <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="m6 4 9 6-9 6z" /></svg>
        <span>{{ nodeName }}</span>
      </span>
      <button
        v-if="optimizationDraft"
        class="prompt-optimize-button"
        type="button"
        aria-label="优化提示词"
        :aria-busy="optimizing"
        :disabled="!canOptimize"
        @click="optimizePrompt"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M9 2.5c.8 3.8 2.2 5.2 6 6-3.8.8-5.2 2.2-6 6-.8-3.8-2.2-5.2-6-6 3.8-.8 5.2-2.2 6-6Z M15.5 12.5v5 M13 15h5" />
        </svg>
        {{ optimizing ? '优化中…' : '优化提示词' }}
      </button>
      <button
        type="button"
        class="prompt-expand-button"
        :aria-label="expanded ? '恢复输入框大小' : '放大输入框'"
        :title="expanded ? '恢复大小' : '放大输入框'"
        :aria-expanded="expanded"
        @click="toggleExpanded"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="expanded" d="M4 10h6V4m0 6L3 3m17 11h-6v6m0-6 7 7" />
          <path v-else d="M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7" />
        </svg>
      </button>
    </header>
    <ol v-if="references.length" class="prompt-references" :class="{ 'is-inactive': textVideo }" :aria-label="textVideo ? '已连接但本次不使用的参考素材' : '已选参考'">
      <li v-for="reference in references" :key="reference.id" class="prompt-reference" :class="{ 'has-error': reference.error, 'is-unused': imageVideo && reference.id !== firstFrameId }" :title="`${reference.label} · ${reference.name}${reference.error ? `：${reference.error}` : ''}`">
        <img v-if="reference.kind === 'image' && reference.url" :src="reference.url" :alt="reference.name" :draggable="false" />
        <template v-else-if="reference.kind === 'video' && reference.url">
          <video :src="reference.url" :aria-label="reference.name" muted playsinline preload="metadata" tabindex="-1"></video>
          <svg class="reference-video-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 8 5-8 5Z" /></svg>
        </template>
        <span v-else class="reference-audio-mark" :aria-label="reference.name">{{ reference.kind === 'audio' ? '♫' : '◇' }}</span>
        <span class="reference-index">{{ reference.label }}</span>
        <button v-if="imageVideo && reference.kind === 'image'" type="button" class="first-frame-select" :aria-label="`选为起始图片 ${reference.name}`" :aria-pressed="reference.id === firstFrameId" @click="emit('update:firstFrame', reference.id)">{{ reference.id === firstFrameId ? '起始图' : '设为起始图' }}</button>
        <span v-if="reference.error" class="reference-warning" :aria-label="reference.error">!</span>
        <button class="reference-remove" type="button" :aria-label="`移除参考 ${reference.name}`" @click="emit('removeReference', reference.id)">×</button>
      </li>
    </ol>
    <ol v-if="textReferences.length" class="text-references" aria-label="已连接文本，按顺序放在当前提示词前">
      <li class="text-references-hint">提示词前：</li>
      <li v-for="(reference, index) in textReferences" :key="reference.id" class="text-reference" :title="reference.text || '空文本'">
        <span>{{ index + 1 }}. {{ reference.name }}</span>
        <button type="button" :aria-label="`移除文本 ${reference.name}`" @click="emit('removeTextReference', reference.id)">×</button>
      </li>
    </ol>
    <PromptEditor
      :key="nodeId"
      ref="input"
      :node-id="nodeId" :label="title"
      :placeholder="kind === 'image' ? '描述画面内容、风格和细节，输入 @ 引用素材' : textVideo ? '描述视频画面、运动和镜头，不使用参考素材' : '描述视频画面与运动，输入 @ 引用素材'"
      :model-value="modelValue" :parts="promptParts" :candidates="textVideo ? [] : candidates" :add-reference="addReference"
      @change="emit('update:promptParts', $event)"
    />
    <div v-if="optimizationFeedback" class="prompt-optimization-feedback" :class="{ 'is-error': optimizationFeedback.failed }">
      <span role="status">{{ optimizationFeedback.message }}</span>
      <button v-if="optimizationFeedback.appliedParts" type="button" aria-label="撤销优化" @click="undoOptimization">撤销</button>
    </div>
    <p v-if="mentionError" class="generation-hint mention-generation-status" role="status">{{ mentionError }}</p>
    <p v-if="generation?.pollingError" class="generation-hint" role="status">{{ generation.pollingError }}</p>
    <button v-if="generation?.taskStatus === 'storage_failed'" class="retry-video-storage" type="button" @click="emit('retryStorage')">重试保存视频</button>
    <p v-if="generation?.error" class="generation-error" role="alert">{{ generation.error }}</p>
    <p v-if="generation?.errorCode === 'SUBMISSION_UNKNOWN'" class="generation-hint" role="status">再次点击生成会创建新任务，原任务可能已受理并产生费用，请先核查原任务。</p>
    <p v-if="canGenerate && ((kind === 'image' && referenceError) || promptTooLong)" class="generation-hint">{{ promptTooLong ? `提示词最多 ${promptLimit} 字` : referenceError }}</p>
    <p v-else-if="apimartImage && promptLength && !inputReady && persistenceEnabled && !mentionError" class="generation-hint">模型参数不完整或无效，请重新选择参数后生成</p>
    <p v-else-if="kind === 'image' && references.length && !hasMentions && (canGenerate || provider === 'apimart')" class="generation-hint">将使用以上 {{ references.length }} 张参考图片{{ provider === 'ark' ? `，生成${image.count === 1 ? '单张图片' : `${image.count} 张图片`}` : '' }}</p>
    <template v-if="kind === 'video'">
      <template v-if="provider === 'ark' && selectedVideoMode === 'reference'">
        <p class="generation-hint">{{ referenceSummary }} · 视频、音频各 ≤{{ videoDefinition.maxReferenceSeconds }} 秒</p>
        <p class="generation-hint video-reference-status" :class="{ 'has-error': referenceError }" role="status">{{ referenceError || '参考素材检查通过' }}</p>
      </template>
      <p v-else-if="textVideo" class="generation-hint video-reference-status" :class="{ 'has-error': referenceError }" role="status">{{ referenceError || (references.length ? '文生视频不会使用已连接参考素材；切回全能参考可继续使用' : '文生视频仅使用提示词，不读取参考素材') }}</p>
      <p v-else-if="imageVideo" class="generation-hint video-reference-status" :class="{ 'has-error': referenceError }" role="status">{{ referenceError || '使用选定图片作为起始画面，其余参考素材保留但本次不提交' }}</p>
      <p v-else class="generation-hint" role="status">{{ apimartReferenceHint }}<template v-if="referenceError"> · {{ referenceError }}</template></p>
    </template>
    <p v-if="canGenerate && creditNotice" class="generation-hint credit-notice" role="status">{{ creditNotice }}</p>
    <button v-if="canGenerate && quoteStatus === 'error' && persistenceEnabled" class="retry-quote" type="button" @click="emit('retryQuote')">重新获取报价</button>
    <footer v-if="editable" class="prompt-generation-footer">
      <div class="generation-options">
        <ImageGenerationControls v-if="kind === 'image'" :key="nodeId" ref="imageControls" :model-value="image" :image-model="imageModel" :selection="modelSelection" :panel-position="layout" @update:model-value="emit('update:imageOptions', $event)" @update:image-model="emit('update:imageModel', $event)" @choose-model="emit('choose-model', $event)" @update:parameter="(key, value) => emit('update:parameter', key, value)" />
        <VideoGenerationControls v-else :key="nodeId" ref="videoControls" :model-value="video" :video-model="videoModel" :video-mode="selectedVideoMode" :selection="modelSelection" :reference-count="references.length" :reference-error="referenceError" :panel-position="layout" @update:model-value="emit('update:videoOptions', $event)" @update:video-model="emit('update:videoModel', $event)" @update:video-mode="emit('update:videoMode', $event)" @choose-model="emit('choose-model', $event)" @update:parameter="(key, value) => emit('update:parameter', key, value)" />
      </div>
      <div v-if="canGenerate" class="generation-actions">
        <details :key="nodeId" class="credit-cost" :class="{ 'has-error': !!creditNotice }">
          <summary class="credit-cost-trigger" :aria-label="`查看本次积分明细：${creditHint}`" title="查看本次积分明细">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.7 1.5 3.8 8h3.5l-.6 6.5 5.5-7H8.6z" /></svg>
            <span aria-live="polite">{{ creditAmount }}</span>
          </summary>
          <div class="credit-cost-popover">{{ creditHint }}</div>
        </details>
        <button type="button" class="generate-button" :disabled="generateDisabled" :aria-label="generateLabel" :title="generateLabel" @click="emit('generate')">
          <span v-if="generating" class="generation-spinner" aria-hidden="true"></span>
          <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15V5m-4 4 4-4 4 4" /></svg>
        </button>
      </div>
      <div v-else class="generation-actions">
        <button type="button" class="generate-button" disabled aria-label="生成暂未接入" title="该模型生成暂未接入">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15V5m-4 4 4-4 4 4" /></svg>
        </button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.retry-video-storage { align-self: flex-start; margin-top: 6px; border: 1px solid #888; border-radius: 6px; padding: 5px 10px; background: #353535; color: #fff; cursor: pointer; }

.node-prompt-panel { position: fixed; z-index: 35; display: flex; flex-direction: column; padding: 12px 16px 18px; border: 1px solid #383838; border-radius: 18px; background: #262626; box-shadow: 0 8px 24px #0003; }
.node-prompt-panel.is-selecting { z-index: 15; }
.node-prompt-panel:not(.is-selecting):has([aria-haspopup][aria-expanded="true"]) { z-index: 45; }
.node-prompt-panel:focus-within { border-color: #505050; }
.prompt-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex: none; }
.prompt-reference-button { display: inline-flex; flex: none; align-items: center; gap: 3px; height: 28px; padding: 0 9px 0 6px; border: 0; border-radius: 14px; background: #353535; color: #d6d6d6; cursor: pointer; font-size: 12px; }
.prompt-reference-button:hover { background: #454545; color: #fff; }
.prompt-reference-button.is-active { background: #29436b; color: #bdd4ff; }
.prompt-reference-button:disabled { opacity: .5; cursor: not-allowed; }
.prompt-reference-button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; }
.text-references { display: flex; flex: none; align-items: center; gap: 6px; overflow-x: auto; margin: 8px 0 0; padding: 2px 0; list-style: none; scrollbar-width: thin; }
.text-references-hint { flex: none; color: #a5a5a5; font-size: 11px; }
.text-reference { display: inline-flex; flex: none; align-items: center; gap: 5px; max-width: 180px; padding: 3px 5px 3px 8px; border: 1px solid #505761; border-radius: 7px; background: #30353c; color: #d6e2f2; font-size: 11px; }
.text-reference span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.text-reference button { flex: none; padding: 0 3px; border: 0; background: none; color: #c4d1e1; font-size: 15px; cursor: pointer; }
.text-reference button:focus-visible { outline: 2px solid #bdd4ff; outline-offset: 1px; }
.prompt-references { display: flex; flex: none; gap: 10px; overflow-x: auto; max-width: 100%; margin: 8px 0 0; padding: 4px 2px; list-style: none; scrollbar-width: thin; scrollbar-color: #555 transparent; }
.prompt-references.is-inactive { opacity: .52; }
.prompt-reference { position: relative; flex: none; width: 48px; height: 48px; border: 1px solid #525252; border-radius: 8px; background: #1a1a1a; }
.prompt-reference.has-error { border-color: #ad875a; }
.prompt-reference.is-unused { opacity: .6; }
.first-frame-select { position: absolute; bottom: 0; left: 0; width: 100%; padding: 2px 0; border: 0; border-radius: 0 0 7px 7px; background: #242424de; color: #ddd; font-size: 9px; cursor: pointer; }
.first-frame-select[aria-pressed="true"] { background: #3c526b; color: #fff; }
.reference-audio-mark { display: grid; place-items: center; height: 100%; color: #bed0e8; font-size: 26px; }
.reference-warning { position: absolute; right: 3px; bottom: 2px; color: #efd0a7; font-size: 13px; font-weight: 700; }
.video-reference-status { max-height: 42px; overflow-y: auto; line-height: 1.6; }
.video-reference-status.has-error { color: #efd0a7; }
.prompt-reference img, .prompt-reference video { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 7px; pointer-events: none; }
.reference-index { position: absolute; top: 2px; left: 2px; min-width: 14px; padding: 0 3px; border-radius: 4px; background: #101010bd; color: #eee; font-size: 10px; line-height: 14px; text-align: center; }
.reference-remove { position: absolute; top: -4px; right: -4px; display: grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 1px solid #666; border-radius: 50%; background: #333; color: #fff; cursor: pointer; font-size: 14px; line-height: 1; }
.reference-remove:hover { background: #5a3333; }
.reference-video-mark { position: absolute; right: 4px; bottom: 4px; width: 14px; height: 14px; fill: #fff; filter: drop-shadow(0 1px 2px #000); pointer-events: none; }
.prompt-accessible-title { position: absolute; width: 1px; height: 1px; overflow: hidden; margin: -1px; padding: 0; clip-path: inset(50%); white-space: nowrap; }
.prompt-node-label { display: inline-flex; align-items: center; gap: 6px; min-width: 0; margin-right: auto; height: 28px; padding: 0 9px; border-radius: 14px; background: #333; color: #b2b2b2; font-size: 12px; line-height: 1; }
.prompt-node-label > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prompt-node-label svg { flex: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; }
.prompt-optimize-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--color-accent, #bbff59) 27%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--color-accent, #bbff59) 8%, transparent);
  color: var(--color-text, #ededed);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.prompt-optimize-button svg { flex: none; width: 15px; height: 15px; fill: none; stroke: var(--color-accent, #bbff59); stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; }
.prompt-optimize-button:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent, #bbff59) 15%, transparent); }
.prompt-optimize-button:active:not(:disabled) { background: color-mix(in srgb, var(--color-accent, #bbff59) 22%, transparent); }
.prompt-optimize-button:disabled:not([aria-busy="true"]) { opacity: .52; cursor: not-allowed; }
.prompt-optimize-button[aria-busy="true"] { cursor: progress; }
.prompt-optimize-button:focus-visible, .prompt-optimization-feedback button:focus-visible { outline: 2px solid var(--color-accent, #bbff59); outline-offset: 2px; }
.prompt-optimization-feedback { display: flex; flex: none; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-top: 6px; color: var(--color-muted, #bbb); font-size: 12px; line-height: 1.5; }
.prompt-optimization-feedback.is-error { color: #f0bd9e; }
.prompt-optimization-feedback button { padding: 0 4px; border: 0; border-radius: 4px; background: none; color: var(--color-accent, #bbff59); font: inherit; cursor: pointer; }
@media (max-width: 420px) {
  .prompt-node-label { flex: 1; padding-inline: 0; }
  .prompt-node-label svg { display: none; }
  .prompt-optimize-button { padding-inline: 6px; }
}
@media (pointer: coarse) {
  .prompt-optimize-button { min-height: 44px; }
}
.prompt-expand-button { display: flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px; margin-right: -4px; border: 0; border-radius: 6px; background: transparent; color: #999; cursor: pointer; }
.prompt-expand-button:hover { background: #373737; color: #eee; }
.prompt-expand-button svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.mention-generation-status { color: #cbb69c; }
.prompt-generation-footer { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; }
.generation-options { display: flex; align-items: center; gap: 12px; min-width: 0; }
.generation-hint { flex: none; margin: 6px 0 0; color: #bbb; font-size: 12px; }
.credit-notice { color: #f0b8a9; }
.retry-quote { align-self: flex-start; margin-top: 5px; border: 0; padding: 0; background: none; color: #bdd4ff; font-size: 12px; cursor: pointer; }
@media (max-width: 600px) { .prompt-generation-footer { align-items: flex-end; gap: 6px; } }
.generation-actions { display: inline-flex; flex: none; align-items: center; gap: 7px; margin-left: auto; }
.credit-cost { position: relative; flex: none; color: #a6a6a6; }
.credit-cost.has-error { color: #e2b296; }
.credit-cost-trigger { display: inline-flex; align-items: center; gap: 3px; min-height: 32px; padding: 0 2px; border-radius: 6px; font-size: 12px; line-height: 1; cursor: pointer; list-style: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
.credit-cost-trigger::-webkit-details-marker { display: none; }
.credit-cost-trigger:hover, .credit-cost[open] .credit-cost-trigger { color: #f1f1f1; }
.credit-cost-trigger:focus-visible, .generate-button:focus-visible { outline: 2px solid #bdd4ff; outline-offset: 2px; }
.credit-cost-trigger svg { width: 13px; height: 13px; fill: currentColor; }
.credit-cost-popover { position: absolute; right: 0; bottom: calc(100% + 9px); z-index: 2; width: min(250px, calc(100vw - 48px)); padding: 11px 12px; border: 1px solid #505050; border-radius: 10px; background: #303030; box-shadow: 0 8px 22px #0006; color: #e5e5e5; font-size: 12px; line-height: 1.6; }
.generate-button { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 34px; height: 34px; padding: 0; border: 0; border-radius: 10px; background: #e4e4e4; color: #202020; cursor: pointer; }
.generate-button:hover:not(:disabled) { background: #fff; }
.generate-button:disabled { background: #858585; color: #242424; cursor: not-allowed; }
.generate-button svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.generation-error { flex: none; max-height: 48px; overflow-y: auto; margin: 8px 0 0; color: #edb6af; font-size: 12px; line-height: 1.6; }
.generation-spinner { width: 13px; height: 13px; border: 1.5px solid #666; border-right-color: transparent; border-radius: 50%; animation: generation-spin 1s linear infinite; }
@keyframes generation-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .generation-spinner { animation: none; } }
</style>
