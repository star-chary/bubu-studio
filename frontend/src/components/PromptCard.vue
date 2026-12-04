<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { gsap as GSAP } from 'gsap'
import type { LibraryPrompt } from '../api/promptLibrary'

defineProps<{ prompt: LibraryPrompt }>()
const card = ref<HTMLElement | null>(null)
const strip = ref<HTMLElement | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const current = ref(0), expanded = ref(false), copyStatus = ref(''), previewIndex = ref(0)
let hoverTimeline: ReturnType<typeof GSAP.timeline> | undefined
let animationContext: ReturnType<typeof GSAP.context> | undefined
let hovering = false
let disposed = false

function enterCard(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  hovering = true
  hoverTimeline?.play()
}
function leaveCard(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  hovering = false
  hoverTimeline?.reverse()
}
onMounted(async () => {
  if (!window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return
  const { gsap } = await import('gsap')
  if (disposed || !card.value) return
  const element = card.value
  const surface = element.querySelector('.card-surface')
  if (!surface) return
  animationContext = gsap.context(() => {
    hoverTimeline = gsap.timeline({ paused: true })
      .to(surface, { y: -5, duration: .3, ease: 'power2.out' })
    const images = element.querySelectorAll('.image-frame img')
    if (images.length) hoverTimeline.to(images, { scale: 1.035, duration: .4, ease: 'power2.out' }, 0)
  }, element)
  if (hovering) hoverTimeline?.play()
})
onBeforeUnmount(() => {
  disposed = true
  animationContext?.revert()
})
function openPreview(index: number) { previewIndex.value = index; dialog.value?.showModal() }
function scrollImages(direction: number) {
  const root = strip.value
  const first = root?.firstElementChild as HTMLElement | null
  if (root && first) root.scrollBy({ left: direction * (first.clientWidth + 5), behavior: 'smooth' })
}
function onScroll() {
  const root = strip.value
  const first = root?.firstElementChild as HTMLElement | null
  if (root && first) current.value = Math.round(root.scrollLeft / (first.clientWidth + 5))
}
async function copy(content: string) {
  try { await navigator.clipboard.writeText(content); copyStatus.value = '已复制' }
  catch { copyStatus.value = '复制失败，请手动选择文字复制' }
}
</script>

<template>
  <article ref="card" class="prompt-card" @pointerenter="enterCard" @pointerleave="leaveCard">
    <div class="card-surface">
      <div v-if="prompt.images.length" class="gallery">
        <div ref="strip" class="image-strip" tabindex="0" :aria-label="`${prompt.title} 的图片，可左右滑动`" @scroll="onScroll" @keydown.left.prevent="scrollImages(-1)" @keydown.right.prevent="scrollImages(1)">
          <div v-for="(picture, index) in prompt.images" :key="picture.id" class="image-frame"><button type="button" class="preview-image" :aria-label="`查看${prompt.title}第 ${index + 1} 张大图`" @click="openPreview(index)"><img :src="picture.url" :alt="`${prompt.title}，第 ${index + 1} 张`" loading="lazy" /></button></div>
        </div>
        <span class="image-count">{{ Math.min(current + 1, prompt.images.length) }} / {{ prompt.images.length }}</span>
        <button v-if="prompt.images.length > 1 && current > 0" type="button" class="image-arrow previous" aria-label="上一张图片" @click="scrollImages(-1)">‹</button>
        <button v-if="prompt.images.length > 1 && current < prompt.images.length - 1" type="button" class="image-arrow next" aria-label="下一张图片" @click="scrollImages(1)">›</button>
      </div>
      <div v-else class="image-empty">暂无图片</div>
      <div class="card-body">
        <h3>{{ prompt.title }}</h3>
        <p class="prompt-text" :class="{ expanded: expanded || prompt.content.length <= 120 }">{{ prompt.content }}</p>
        <div class="card-actions"><button v-if="prompt.content.length > 120" type="button" class="expand" @click="expanded = !expanded">{{ expanded ? '收起' : '展开全文' }}</button><span class="copy-status" role="status">{{ copyStatus }}</span><button type="button" class="copy" @click="copy(prompt.content)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>复制提示词</button></div>
      </div>
    </div>
    <dialog ref="dialog" class="image-dialog" :aria-label="`${prompt.title}大图`" @click.self="dialog?.close()" @keydown.left.prevent="previewIndex = Math.max(0, previewIndex - 1)" @keydown.right.prevent="previewIndex = Math.min(prompt.images.length - 1, previewIndex + 1)">
      <button type="button" class="close-preview" aria-label="关闭大图" @click="dialog?.close()">×</button>
      <img v-if="prompt.images[previewIndex]" :src="prompt.images[previewIndex].url" :alt="`${prompt.title}，第 ${previewIndex + 1} 张`" />
      <div class="preview-controls"><button type="button" :disabled="previewIndex === 0" @click="previewIndex--">上一张</button><span>{{ previewIndex + 1 }} / {{ prompt.images.length }}</span><button type="button" :disabled="previewIndex >= prompt.images.length - 1" @click="previewIndex++">下一张</button></div>
    </dialog>
  </article>
</template>

<style scoped>
.prompt-card { min-width: 0; }
.card-surface { padding: 10px; overflow: hidden; border: 1px solid #34392f; border-radius: 20px; background: #171a15; transition: border-color 180ms ease, box-shadow 180ms ease; }
.prompt-card:focus-within .card-surface { border-color: #82996e; }
.gallery { position: relative; overflow: hidden; border-radius: 13px; background: #20231e; }
.image-strip { display: flex; gap: 5px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: none; }
.image-strip::-webkit-scrollbar { display: none; }
.image-frame { flex: 0 0 72%; height: clamp(190px, 19vw, 285px); overflow: hidden; scroll-snap-align: start; background: #292d26; }
.image-frame:only-child { flex-basis: 100%; }
.preview-image { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: transparent; cursor: zoom-in; }
.image-frame img { display: block; width: 100%; height: 100%; object-fit: cover; }
.image-count { position: absolute; left: 12px; bottom: 12px; padding: 5px 9px; border-radius: 999px; background: #10120fbd; color: #f4f2e8; font-size: 11px; pointer-events: none; }
.image-arrow { position: absolute; top: 50%; display: grid; place-items: center; width: 34px; height: 34px; padding: 0 0 3px; transform: translateY(-50%); border: 1px solid #ffffff40; border-radius: 50%; background: #141713d9; color: white; font-size: 26px; line-height: 1; cursor: pointer; }
.image-arrow:hover { background: #0d0f0c; }.previous { left: 10px; }.next { right: 10px; }
.image-empty { display: flex; height: 210px; flex-direction: column; align-items: center; justify-content: center; gap: 12px; border-radius: 13px; background: #22251f; color: #969e90; font-size: 13px; }
.image-empty::before { color: #d9b9e2; content: '✦'; font-size: 24px; }
.card-body { padding: 20px 12px 8px; }
h3 { margin: 0 0 10px; color: #f1f0e6; font-size: 18px; font-weight: 600; overflow-wrap: anywhere; }
.prompt-text { display: -webkit-box; min-height: 44px; margin: 0; overflow: hidden; color: #a5aa9e; font-size: 13px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.prompt-text.expanded { display: block; }
.card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 36px; margin-top: 16px; }
.expand { padding: 5px 0; border: 0; background: none; color: #c1c8b8; cursor: pointer; font-size: 12px; }
.expand:hover { color: var(--bubu-brand); }
.copy-status { min-width: 0; margin-left: auto; color: #b5c4ab; font-size: 12px; overflow-wrap: anywhere; }
.copy { display: inline-flex; align-items: center; gap: 7px; padding: 9px 13px; border: 1px solid #50574a; border-radius: 999px; background: #252a21; color: #edf1e8; font-size: 12px; cursor: pointer; white-space: nowrap; transition: background 180ms ease, border-color 180ms ease, color 180ms ease; }
.copy:hover { border-color: var(--bubu-brand); background: var(--bubu-brand); color: #141710; }.copy svg { width: 15px; height: 15px; }
.image-dialog { position: fixed; width: min(1200px, 95vw); height: min(860px, 90dvh); padding: 54px 22px 66px; border: 1px solid #485041; border-radius: 16px; background: #1a1d18; color: #eee; }
.image-dialog::backdrop { background: #000c; }
.image-dialog > img { width: 100%; height: 100%; object-fit: contain; }
.close-preview { position: absolute; top: 10px; right: 16px; width: 35px; height: 35px; border: 0; background: transparent; color: #eee; font-size: 27px; cursor: pointer; }
.preview-controls { position: absolute; right: 0; bottom: 17px; left: 0; display: flex; align-items: center; justify-content: center; gap: 20px; font-size: 12px; }
.preview-controls button { padding: 7px 12px; border: 1px solid #555; border-radius: 7px; background: #333; color: #eee; cursor: pointer; }
@media (hover: hover) and (pointer: fine) {
  .prompt-card:hover .card-surface { border-color: #81996e; box-shadow: 0 18px 46px #0006; }
}
@media (max-width: 600px) { .image-frame { height: 220px; } .card-body { padding: 17px 8px 8px; } }
@media (prefers-reduced-motion: reduce) { .card-surface, .copy { transition: none; } .image-strip { scroll-behavior: auto; } }
</style>
