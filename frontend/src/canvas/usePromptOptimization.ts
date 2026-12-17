import { computed, onBeforeUnmount, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import { PersistenceError, persistenceRequest } from '../api/persistence'
import { normalizeParts, promptText, providerPromptText, type PromptPart } from './prompt'

interface OptimizationDraft {
  nodeId: string
  kind: 'image' | 'video'
  parts: PromptPart[]
  maxCharacters?: number
  labels: Record<string, string>
  referenceIds: string[]
  videoMode?: string
  firstFrameId?: string
  selectingReferences: boolean
}

interface OptimizationEditor {
  applyOptimizedPrompt(parts: PromptPart[]): boolean
  undoEdit(): void
}

interface OptimizationFeedback {
  message: string
  failed?: boolean
  appliedParts?: string
}

const typedReference = /[@＠](图片|图像|图|视频|音频|image|video|audio)[ \t]*[0-9０-９]+/giu

function maskPrompt(parts: PromptPart[]) {
  const original = promptText(parts).toUpperCase()
  let marker = 'BUBU_REF'
  while (original.includes(marker)) marker += 'X'

  const saved: { token: string; part: PromptPart }[] = []
  const protect = (part: PromptPart, kind: string) => {
    const token = `[[${marker}_${kind}_${saved.length + 1}]]`
    saved.push({ token, part })
    return token
  }
  const prompt = parts.map((part) => {
    if (part.type === 'reference') return protect(part, part.kind.toUpperCase())
    return part.text.replace(typedReference, (text: string, label: string) => {
      const name = label.toLowerCase()
      const kind = name === '音频' || name === 'audio' ? 'AUDIO' : name === '视频' || name === 'video' ? 'VIDEO' : 'IMAGE'
      return protect({ type: 'text', text }, kind)
    })
  }).join('').trim()

  return { prompt, marker, saved }
}

function restorePrompt(optimized: string, { marker, saved }: ReturnType<typeof maskPrompt>): PromptPart[] | null {
  const token = new RegExp(`(\\[\\[${marker}_[^\\]\\r\\n]*\\]\\])`, 'g')
  const fragments = optimized.trim().split(token)
  if (fragments.length !== saved.length * 2 + 1) return null

  const parts: PromptPart[] = []
  for (let index = 0; index < fragments.length; index++) {
    const fragment = fragments[index]!
    if (index % 2 === 0) {
      if (fragment.toUpperCase().includes(marker) || fragment.search(typedReference) >= 0) return null
      parts.push({ type: 'text', text: fragment })
    } else {
      const expected = saved[(index - 1) / 2]!
      if (fragment !== expected.token) return null
      parts.push(expected.part)
    }
  }
  return normalizeParts(parts)
}

export function usePromptOptimization(draft: ComputedRef<OptimizationDraft | null>, editor: Ref<OptimizationEditor | null>) {
  const pending = shallowRef<AbortController | null>(null)
  const result = shallowRef<OptimizationFeedback | null>(null)
  const optimizing = computed(() => pending.value !== null)
  const canOptimize = computed(() => {
    const source = draft.value
    return !!source && !source.selectingReferences && !optimizing.value && (source.maxCharacters === undefined || source.maxCharacters > 0) &&
      source.parts.some((part) => part.type === 'text' && part.text.trim())
  })
  const currentParts = computed(() => JSON.stringify(draft.value?.parts))
  const optimizationFeedback = computed(() => {
    if (result.value?.appliedParts && result.value.appliedParts !== currentParts.value) return null
    return result.value
  })
  watch(currentParts, (parts) => {
    if (result.value?.appliedParts && result.value.appliedParts !== parts) result.value = null
  })

  function reset() {
    pending.value?.abort()
    pending.value = null
    result.value = null
  }
  watch(() => draft.value?.nodeId, reset)
  onBeforeUnmount(reset)

  async function optimizePrompt() {
    const source = draft.value
    const input = editor.value
    if (!canOptimize.value || !source || !input) return
    const snapshot = JSON.stringify(source)
    const masked = maskPrompt(source.parts)
    const controller = new AbortController()
    pending.value = controller
    result.value = null
    try {
      const optimized = await persistenceRequest<{ prompt: string }>('/api/prompts/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: source.kind, prompt: masked.prompt, maxCharacters: source.maxCharacters }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40_000)]),
      })
      if (pending.value !== controller) return
      if (snapshot !== JSON.stringify(draft.value) || input !== editor.value) {
        result.value = { message: '提示词或参考素材已更新，请重新优化。', failed: true }
        return
      }
      const parts = typeof optimized.prompt === 'string' ? restorePrompt(optimized.prompt, masked) : null
      if (!parts) {
        result.value = { message: '优化结果的素材引用校验失败，请重试。', failed: true }
        return
      }
      const text = providerPromptText(parts, source.labels)
      if (!text || (source.maxCharacters !== undefined && [...text].length > source.maxCharacters)) {
        result.value = { message: '优化结果为空或超出可用字数，请重试。', failed: true }
        return
      }
      const appliedParts = JSON.stringify(parts)
      if (appliedParts === JSON.stringify(source.parts)) {
        result.value = { message: '当前提示词已足够清楚。' }
      } else if (input.applyOptimizedPrompt(parts)) {
        result.value = { message: '提示词已优化', appliedParts }
      } else {
        result.value = { message: '请完成当前输入后再优化。', failed: true }
      }
    } catch (cause) {
      if (pending.value !== controller) return
      result.value = {
        message: cause instanceof PersistenceError ? cause.message : '提示词优化失败，请重试。',
        failed: true,
      }
    } finally {
      if (pending.value === controller) pending.value = null
    }
  }

  function undoOptimization() {
    if (!optimizationFeedback.value?.appliedParts) return
    editor.value?.undoEdit()
    result.value = null
  }

  return { optimizing, canOptimize, optimizationFeedback, optimizePrompt, undoOptimization }
}
