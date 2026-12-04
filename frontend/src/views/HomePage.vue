<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { persistenceRequest, writeJSON, type CanvasSummary, type SavedCanvas } from '../api/persistence'
import HomeAssistant from '../components/HomeAssistant.vue'

const props = withDefaults(defineProps<{ authenticated?: boolean; serviceError?: string; sessionNotice?: string }>(), {
  authenticated: false,
  serviceError: '',
  sessionNotice: '',
})
const emit = defineEmits<{ login: []; retry: [] }>()
const canvases = ref<CanvasSummary[]>([])
const loading = ref(true)
const enabled = ref(false)
const error = ref('')
const hasMore = ref(false)
const dialog = ref<HTMLDialogElement | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)
const title = ref('')
const creating = ref(false)
const createError = ref('')
let creationId = ''
let offset = 0
const temporaryURL = `/?temporary=${crypto.randomUUID()}`

async function load(append = false) {
  loading.value = true
  error.value = ''
  try {
    if (!append) {
      const config = await persistenceRequest<{ enabled: boolean }>('/api/persistence/config')
      if (typeof config.enabled !== 'boolean') throw new Error('无法读取画布服务状态，请重试。')
      enabled.value = config.enabled
      if (!enabled.value) return
    }
    const result = await persistenceRequest<{ canvases: CanvasSummary[]; hasMore: boolean }>(`/api/canvases?limit=24&offset=${append ? offset : 0}`)
    if (append) {
      const ids = new Set(canvases.value.map((canvas) => canvas.id))
      canvases.value.push(...result.canvases.filter((canvas) => !ids.has(canvas.id)))
      offset += result.canvases.length
    } else { canvases.value = result.canvases; offset = result.canvases.length }
    hasMore.value = result.hasMore
  } catch (cause) { error.value = cause instanceof Error ? cause.message : '画布列表加载失败，请重试。' }
  finally { loading.value = false }
}

async function openCreate() {
  if (!props.authenticated) { emit('login'); return }
  title.value = ''
  createError.value = ''
  creationId = crypto.randomUUID()
  dialog.value?.showModal()
  await nextTick()
  titleInput.value?.focus()
}
async function create() {
  if (creating.value) return
  creating.value = true
  createError.value = ''
  try {
    const canvas = await writeJSON<SavedCanvas>('/api/canvases', { id: creationId, title: title.value.trim() || '未命名画布' })
    location.assign(`/?canvas=${encodeURIComponent(canvas.id)}`)
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : '创建失败，请重试。'
    creating.value = false
  }
}
function preview(canvas: CanvasSummary) {
  if (!canvas.preview.length) return []
  const minX = Math.min(...canvas.preview.map((node) => node.position.x))
  const minY = Math.min(...canvas.preview.map((node) => node.position.y))
  const width = Math.max(...canvas.preview.map((node) => node.position.x)) - minX + 260
  const height = Math.max(...canvas.preview.map((node) => node.position.y)) - minY + 190
  const scale = Math.min(240 / width, 110 / height, .36)
  return canvas.preview.map((node) => ({ ...node,
    x: (300 - width * scale) / 2 + (node.position.x - minX) * scale,
    y: (160 - height * scale) / 2 + (node.position.y - minY) * scale,
    width: 260 * scale, height: 190 * scale,
  }))
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}
onMounted(() => { if (props.authenticated) void load() })
watch(() => props.authenticated, (value) => { if (value) void load(); else canvases.value = [] })
</script>

<template>
  <div class="home-page">
    <main class="home-main">
      <div class="library-heading">
        <span class="heading-sparkle" aria-hidden="true">✦</span>
        <h1>我的画布</h1>
        <p>从一个想法开始，或接着上次继续。</p>
        <button class="create-canvas-button" type="button" :disabled="authenticated && (!enabled || loading)" @click="openCreate">
          <span aria-hidden="true">＋</span> 新建画布
        </button>
      </div>
      <section class="library-section" aria-labelledby="library-title">
        <div class="library-toolbar">
          <div>
            <h2 id="library-title">全部画布</h2>
            <p v-if="authenticated">按最近修改排序</p>
          </div>
          <button v-if="authenticated" class="refresh-button" type="button" aria-label="刷新列表" title="刷新列表" :disabled="loading" @click="load()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 1-2-5l3 3"/></svg>
          </button>
        </div>
        <div class="library-scroll">
          <div v-if="serviceError" class="library-notice" role="alert">
            <p>登录服务暂时不可用：{{ serviceError }}</p><button class="secondary-button" type="button" @click="emit('retry')">重新连接</button>
          </div>
          <p v-else-if="sessionNotice" class="session-notice" role="status">{{ sessionNotice }}</p>
          <div v-if="error" class="library-notice" role="alert">
            <p>{{ error }}</p><button class="secondary-button" type="button" :disabled="loading" @click="load()">重新加载</button>
          </div>
          <p v-if="authenticated && loading && !canvases.length" class="library-status" role="status">正在加载画布…</p>
          <div v-else-if="authenticated && !enabled && !error" class="library-notice">
            <h2>画布保存服务未启用</h2>
            <p>启动数据库和后端后，便可新建画布并在这里继续编辑。</p>
            <a :href="temporaryURL">进入临时画布</a><p class="temporary-hint">临时内容在离开或刷新后不会保留。</p>
          </div>
          <template v-if="!authenticated || enabled">
            <p v-if="!authenticated" class="empty-library">登录后，你的画布会出现在这里。</p>
            <p v-else-if="!loading && !error && !canvases.length" class="empty-library">还没有画布。新建一张，放入你的第一份素材。</p>
            <div class="canvas-list">
              <a v-for="canvas in authenticated ? canvases : []" :key="canvas.id" class="canvas-card" :href="`/?canvas=${canvas.id}`" :aria-label="`打开画布：${canvas.title}（${canvas.id.slice(0, 8)}）`">
                <div class="canvas-preview" aria-hidden="true">
                  <svg v-if="canvas.preview.length" viewBox="0 0 300 160" fill="none">
                    <g v-for="(node, index) in preview(canvas)" :key="index" :class="`preview-${node.kind}`">
                      <rect :x="node.x" :y="node.y" :width="node.width" :height="node.height" rx="5" />
                      <path :d="`M${node.x + node.width * .2} ${node.y + node.height * .75}h${node.width * .6}`" />
                      <text v-if="node.width > 32" :x="node.x + node.width / 2" :y="node.y + node.height * .48" text-anchor="middle">{{ node.kind === 'image' ? '图片' : node.kind === 'video' ? '视频' : node.kind === 'text' ? '文本' : '音频' }}</text>
                    </g>
                  </svg>
                  <svg v-else class="empty-preview" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="8" y="8" width="32" height="32" rx="6"/><path d="M24 17v14M17 24h14"/></svg>
                </div>
                <div class="canvas-card-info">
                  <h3 :title="canvas.title">{{ canvas.title }}</h3>
                  <div class="canvas-card-meta"><time :datetime="canvas.updatedAt">{{ formatDate(canvas.updatedAt) }}</time><span aria-hidden="true">·</span><span>{{ canvas.nodeCount ? `${canvas.nodeCount} 个节点` : '空白画布' }}</span></div>
                </div>
                <span class="canvas-card-arrow" aria-hidden="true">↗</span>
              </a>
            </div>
            <button v-if="authenticated && hasMore" class="secondary-button more-canvases" type="button" :disabled="loading" @click="load(true)">{{ loading ? '正在加载…' : '加载更多画布' }}</button>
          </template>
        </div>
      </section>
    </main>
    <HomeAssistant />
    <dialog ref="dialog" class="create-dialog" aria-labelledby="create-title" @cancel="creating && $event.preventDefault()">
      <form @submit.prevent="create">
        <div class="dialog-heading"><h2 id="create-title">新建画布</h2><button class="quiet-button" type="button" aria-label="关闭新建画布" :disabled="creating" @click="dialog?.close()">×</button></div>
        <p>给这次创作起个名字，方便下次找到。</p>
        <label for="canvas-title">画布名称</label>
        <input id="canvas-title" ref="titleInput" v-model="title" maxlength="80" placeholder="未命名画布" autocomplete="off" :disabled="creating" />
        <p v-if="createError" class="create-error" role="alert">{{ createError }}</p>
        <div class="dialog-actions"><button class="secondary-button" type="button" :disabled="creating" @click="dialog?.close()">取消</button><button class="primary-button" type="submit" :disabled="creating">{{ creating ? '正在创建…' : '创建画布' }}</button></div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.home-page {
  height: 100%;
  overflow: hidden;
  background: #0d0e0d;
  color: #f4f2e8;
}
.home-main { display: grid; grid-template-columns: minmax(0, .53fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: clamp(34px, 4vw, 60px); height: 100%; max-width: 1530px; margin: 0 auto; padding: clamp(50px, 5vw, 72px) clamp(24px, 4vw, 64px) clamp(30px, 4vw, 64px); }
.library-heading { display: flex; min-width: 0; min-height: 0; flex-direction: column; align-items: flex-start; justify-content: center; padding: 30px clamp(26px, 3vw, 48px) 80px 0; border-right: 1px solid #33352f; }
.heading-sparkle { margin-bottom: 14px; background: linear-gradient(140deg, #ffb36e, #f4a2cb); background-clip: text; color: transparent; font-size: 36px; line-height: 1; }
.library-heading h1 { margin: 0 0 14px; font-size: clamp(44px, 5vw, 80px); font-weight: 700; letter-spacing: -.05em; line-height: 1.16; white-space: nowrap; }
.library-heading p, .create-dialog p { margin: 0; color: #a5a69d; font-size: 15px; line-height: 1.7; }
.create-canvas-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 210px; min-height: 64px; margin-top: 34px; padding: 14px 29px; border: 1px solid var(--bubu-brand); border-radius: 999px; background: var(--bubu-brand); color: #151711; font-size: 18px; font-weight: 700; white-space: nowrap; cursor: pointer; transition: background 160ms ease, transform 160ms ease; }
.create-canvas-button > span { font-size: 23px; font-weight: 400; line-height: 1; }
.create-canvas-button:hover:not(:disabled) { background: #cdff85; transform: translateY(-2px); }
.create-canvas-button:disabled { opacity: .5; cursor: not-allowed; }
.library-section { display: flex; min-width: 0; min-height: 0; flex-direction: column; }
.library-toolbar { display: flex; flex: none; align-items: flex-end; justify-content: space-between; gap: 20px; min-height: 110px; margin-bottom: 32px; }
.library-toolbar h2 { margin: 0; font-size: clamp(28px, 2.8vw, 42px); font-weight: 650; letter-spacing: -.04em; line-height: 1.2; }
.library-toolbar p { margin: 10px 0 0; color: #a5a69d; font-size: 14px; }
.refresh-button { display: grid; width: 42px; height: 42px; flex: none; place-items: center; border: 0; border-radius: 50%; background: transparent; color: #e4e3d8; cursor: pointer; }
.refresh-button:hover:not(:disabled) { background: #24261f; }
.refresh-button:disabled { opacity: .5; cursor: default; }
.refresh-button svg { width: 23px; height: 23px; }
.library-scroll { flex: 1; min-height: 0; padding-right: 18px; overflow-y: auto; overscroll-behavior-y: contain; }
.library-scroll::-webkit-scrollbar { width: 6px; }
.library-scroll::-webkit-scrollbar-track { margin-block: 4px; background: transparent; }
.library-scroll::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--bubu-brand); }
.library-scroll::-webkit-scrollbar-button { display: none; }
@supports not selector(::-webkit-scrollbar) {
  .library-scroll { scrollbar-color: var(--bubu-brand) transparent; scrollbar-width: thin; }
}
.canvas-list { display: grid; gap: 18px; }
.canvas-card { display: flex; align-items: center; min-width: 0; gap: clamp(18px, 2vw, 30px); padding: 13px; border: 1px solid #373a34; border-radius: 20px; color: inherit; text-decoration: none; transition: border-color 160ms ease, background 160ms ease; }
.canvas-card:hover { border-color: #73776b; background: #171915; }
.canvas-preview { position: relative; display: grid; width: clamp(160px, 19vw, 250px); flex: none; aspect-ratio: 2.1 / 1; place-items: center; overflow: hidden; border-radius: 13px; background: #20211f; }
.canvas-preview > svg:not(.empty-preview) { display: block; width: 100%; height: 100%; }
.canvas-preview g rect { fill: #d2b2e5; stroke: #eddaf5; stroke-width: .8; }
.canvas-preview g path { stroke: #493d4e; stroke-width: 1.4; }
.canvas-preview text { fill: #2a252b; font-size: 9px; font-family: 'Microsoft YaHei', sans-serif; }
.canvas-preview .preview-video rect { fill: #ffb66f; stroke: #ffcf9c; }
.canvas-preview .preview-audio rect { fill: #ff9f8d; stroke: #ffcec4; }
.canvas-preview .empty-preview { width: 42px; height: 42px; color: #777a71; }
.canvas-card-info { min-width: 0; flex: 1; }
.canvas-card h3 { overflow: hidden; margin: 0 0 10px; color: #f3f1e7; font-size: clamp(16px, 1.4vw, 21px); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.canvas-card-meta { display: flex; flex-wrap: wrap; gap: 9px; color: #a8a99f; font-size: 13px; line-height: 1.5; }
.canvas-card-arrow { padding: 0 13px; color: #aaa99f; font-size: 19px; }
.create-canvas-button:focus-visible, .refresh-button:focus-visible, .canvas-card:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid #f1efe5; outline-offset: 4px; }
.primary-button, .secondary-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 42px; padding: 10px 18px; border-radius: 9px; font-size: 13px; white-space: nowrap; cursor: pointer; }
.primary-button { border: 1px solid var(--bubu-brand); background: var(--bubu-brand); color: #151711; font-weight: 600; }
.primary-button:hover:not(:disabled) { background: #cdff85; }
.secondary-button { border: 1px solid #50534a; background: #272923; color: #e8e8e2; }
.secondary-button:hover:not(:disabled) { background: #34372f; }
.quiet-button { padding: 8px; border: 0; background: none; color: #aaa; font-size: 12px; cursor: pointer; }
.quiet-button:hover { color: #f1f1ef; }
.library-status, .empty-library, .session-notice { margin: 0 0 24px; color: #a5a69d; font-size: 13px; line-height: 1.8; }
.empty-library { padding: 38px 22px; border: 1px dashed #3d4038; border-radius: 18px; text-align: center; }
.library-notice { margin-bottom: 24px; padding: 22px; border: 1px solid #575044; border-radius: 10px; background: #282620; color: #e9d8b7; font-size: 13px; }
.library-notice h2 { font-size: 17px; font-weight: 500; }
.library-notice a { display: inline-block; margin-top: 10px; color: #dfdfdd; }
.temporary-hint { font-size: 12px; }
.more-canvases { display: flex; margin: 30px auto 0; }
.create-dialog { width: min(440px, calc(100vw - 32px)); padding: 28px; border: 1px solid #4d4f49; border-radius: 16px; background: #242620; color: #f1f1ef; box-shadow: 0 24px 80px #0006; }
.create-dialog::backdrop { background: #080808c2; }
.dialog-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.dialog-heading h2 { margin: 0; font-size: 20px; font-weight: 500; }
.dialog-heading button { padding: 0 5px; font-size: 24px; }
.create-dialog label { display: block; margin: 25px 0 10px; font-size: 13px; }
.create-dialog input { width: 100%; padding: 12px; border: 1px solid #555851; border-radius: 7px; background: #171915; color: #f1f1ef; font: inherit; font-size: 14px; }
.dialog-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 28px; }
.create-dialog .create-error { margin-top: 14px; color: #efb6a5; }
@media (max-width: 850px) {
  .home-main { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: 42px; padding-top: 46px; }
  .library-heading { min-height: 0; padding: 8px 0 42px; border-right: 0; border-bottom: 1px solid #33352f; }
  .heading-sparkle { font-size: 29px; }
  .library-heading h1 { font-size: clamp(40px, 8vw, 56px); }
  .create-canvas-button { min-width: 165px; min-height: 54px; margin-top: 26px; font-size: 15px; }
  .library-toolbar { min-height: 0; margin-bottom: 22px; }
}
@media (max-width: 500px) {
  .home-main { gap: 32px; padding: 35px 20px 24px; }
  .library-heading { padding-bottom: 32px; }
  .library-heading p { font-size: 13px; }
  .library-toolbar h2 { font-size: 25px; }
  .library-toolbar p { margin-top: 7px; font-size: 12px; }
  .library-scroll { padding-right: 12px; }
  .canvas-list { gap: 12px; }
  .canvas-card { gap: 14px; padding: 9px; border-radius: 15px; }
  .canvas-preview { width: 34%; min-width: 90px; border-radius: 10px; }
  .canvas-card h3 { margin-bottom: 6px; font-size: 15px; }
  .canvas-card-meta { gap: 5px; font-size: 11px; }
  .canvas-card-arrow { padding: 0 4px 0 0; font-size: 16px; }
}
@media (max-width: 850px) and (max-height: 700px) {
  .home-main { gap: 16px; padding-top: 16px; padding-bottom: 16px; }
  .library-heading { padding: 0 0 16px; }
  .heading-sparkle { margin-bottom: 5px; font-size: 20px; }
  .library-heading h1 { margin-bottom: 6px; font-size: 34px; }
  .library-heading p { font-size: 12px; }
  .create-canvas-button { min-height: 44px; margin-top: 12px; padding: 10px 24px; }
  .library-toolbar { margin-bottom: 10px; }
}
@media (prefers-reduced-motion: reduce) { .create-canvas-button, .canvas-card { transition: none; } }
</style>
