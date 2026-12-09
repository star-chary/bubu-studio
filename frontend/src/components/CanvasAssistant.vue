<script setup lang="ts">
import { ArrowUp, Minus, Sparkles } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import HomeOrb from './HomeOrb.vue'

const open = defineModel<boolean>('open', { required: true })
const minimizedScrollTop = shallowRef<number | null>(null)
const draft = shallowRef('')
const messages = ref<{ id: string; text: string }[]>([])
const messageText = computed(() => draft.value.trim())
const launcherLabel = computed(() => minimizedScrollTop.value === null ? '打开创作助手' : '恢复创作助手')
const launcher = useTemplateRef<HTMLButtonElement>('launcher')
const panel = useTemplateRef<HTMLElement>('panel')
const thread = useTemplateRef<HTMLElement>('thread')
const composer = useTemplateRef<HTMLTextAreaElement>('composer')
let gsap: typeof import('gsap').gsap | undefined

onMounted(async () => {
  gsap = (await import('gsap').catch(() => undefined))?.gsap
})

watch(open, (visible, _, onCleanup) => {
  const element = panel.value
  const animation = gsap
  if (!visible || !element || !animation) return

  const motion = animation.matchMedia()
  motion.add('(prefers-reduced-motion: no-preference)', () => {
    animation.fromTo(element, { x: 10, opacity: 0 }, {
      x: 0,
      opacity: 1,
      duration: 0.18,
      ease: 'power2.out',
      clearProps: 'transform,opacity',
    })
  })
  onCleanup(() => motion.revert())
}, { flush: 'post' })

async function openPanel() {
  const scrollTop = minimizedScrollTop.value
  minimizedScrollTop.value = null
  open.value = true
  await nextTick()
  if (!open.value) return
  if (thread.value) thread.value.scrollTop = scrollTop ?? thread.value.scrollHeight
  panel.value?.focus({ preventScroll: true })
}

async function minimizePanel() {
  minimizedScrollTop.value = thread.value?.scrollTop ?? 0
  open.value = false
  await nextTick()
  if (!open.value) launcher.value?.focus({ preventScroll: true })
}

async function send() {
  if (!messageText.value) return
  messages.value.push({ id: crypto.randomUUID(), text: messageText.value })
  draft.value = ''
  await nextTick()
  if (!open.value) return
  if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
  composer.value?.focus({ preventScroll: true })
}

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void send()
}

function onEscape(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  void minimizePanel()
}
</script>

<template>
  <button
    v-show="!open"
    ref="launcher"
    class="assistant-launcher"
    type="button"
    :aria-label="launcherLabel"
    :title="launcherLabel"
    aria-controls="canvas-assistant-panel"
    :aria-expanded="open"
    @click="openPanel"
  >
    <span v-if="minimizedScrollTop !== null" class="assistant-minimized-title" aria-hidden="true">创作助手</span>
    <HomeOrb class="assistant-orb" />
  </button>

  <section
    v-show="open"
    id="canvas-assistant-panel"
    ref="panel"
    class="assistant-panel"
    role="dialog"
    aria-labelledby="canvas-assistant-title"
    aria-describedby="canvas-assistant-notice"
    tabindex="-1"
    @pointerdown.stop
    @wheel.stop
    @keydown.esc="onEscape"
  >
    <header class="assistant-header">
      <span class="assistant-symbol"><Sparkles :size="18" aria-hidden="true" /></span>
      <h2 id="canvas-assistant-title">创作助手</h2>
      <button type="button" aria-label="最小化创作助手" title="最小化" @click="minimizePanel">
        <Minus :size="18" aria-hidden="true" />
      </button>
    </header>

    <p id="canvas-assistant-notice" class="assistant-notice">聊天功能正在开发中，暂时不会回复消息。</p>

    <div ref="thread" class="assistant-thread" role="log" aria-label="聊天消息">
      <p v-if="!messages.length" class="assistant-empty">有什么想做的画面？</p>
      <p v-for="message in messages" :key="message.id" class="assistant-message">{{ message.text }}</p>
    </div>

    <form class="assistant-composer" @submit.prevent="send">
      <textarea
        ref="composer"
        v-model="draft"
        rows="2"
        placeholder="输入创作想法…"
        aria-label="输入消息"
        @keydown="onComposerKeydown"
      ></textarea>
      <button class="assistant-send" type="submit" aria-label="发送消息" :disabled="!messageText">
        <ArrowUp :size="20" aria-hidden="true" />
      </button>
    </form>
  </section>
</template>

<style scoped>
.assistant-launcher,
.assistant-panel {
  position: absolute;
  z-index: 18; /* 画布的右键菜单和节点工具可以出现在助手上方。 */
}
.assistant-launcher {
  --orb-size: 64px;
  right: max(20px, env(safe-area-inset-right, 0px));
  bottom: calc(max(24px, env(safe-area-inset-bottom, 0px)) + 56px);
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0;
  border: 0;
  border-radius: calc(var(--orb-size) / 2);
  background: transparent;
  cursor: pointer;
}
.assistant-orb { width: var(--orb-size); }
.assistant-minimized-title {
  padding: 8px 12px;
  border: 1px solid #475542;
  border-radius: 999px;
  background: #252e22;
  color: #e4f1da;
  font-size: 13px;
  font-weight: 600;
}
.assistant-panel {
  top: 82px;
  right: var(--canvas-assistant-right);
  bottom: max(18px, env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  width: var(--canvas-assistant-width);
  overflow: hidden;
  border: 1px solid #3b4437;
  border-radius: 18px;
  background: #191c18;
  color: var(--color-text);
  box-shadow: 0 22px 58px #0007;
}
.assistant-panel:focus { outline: none; }
.assistant-header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  min-height: 64px;
  padding: 0 12px 0 18px;
  border-bottom: 1px solid #30382d;
}
.assistant-symbol {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  margin-right: 5px;
  border: 1px solid #45583b;
  border-radius: 9px;
  background: #2c3925;
  color: #c3f3a0;
}
.assistant-header h2 { flex: 1; margin: 0; font-size: 17px; font-weight: 650; }
.assistant-header button {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #bec7bb;
  cursor: pointer;
}
.assistant-header button:hover { background: #30382c; color: var(--color-text); }
.assistant-notice {
  flex: none;
  margin: 12px 16px 0;
  padding: 8px 11px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: #20241e;
  color: #b7c1b3;
  font-size: 12px;
  line-height: 1.6;
}
.assistant-thread {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 20px;
}
.assistant-thread p { margin: 0; }
.assistant-thread .assistant-empty {
  margin: auto;
  color: var(--color-muted);
  font-size: 14px;
  text-align: center;
}
.assistant-message {
  align-self: flex-end;
  flex: none;
  max-width: 84%;
  padding: 11px 14px;
  overflow-wrap: anywhere;
  border: 1px solid #3b4b34;
  border-radius: 14px 14px 5px 14px;
  background: #293624;
  color: #eff5e8;
  font-size: 15px;
  line-height: 1.7;
  white-space: pre-wrap;
}
.assistant-composer {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 6px;
  margin: 0 16px 16px;
  padding: 11px 9px 9px 13px;
  border: 1px solid #4b5945;
  border-radius: 15px;
  background: #22271f;
}
.assistant-composer:focus-within { border-color: #788a69; }
.assistant-composer textarea {
  width: 100%;
  min-height: 42px;
  padding: 0;
  resize: none;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--color-text);
  font: inherit;
  font-size: 15px;
  line-height: 1.6;
}
.assistant-composer textarea::placeholder { color: #a8b2a4; }
.assistant-send {
  display: grid;
  align-self: flex-end;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 11px;
  background: var(--color-accent);
  color: #182011;
  cursor: pointer;
}
.assistant-send:not(:disabled):hover { background: #ceff87; }
.assistant-send:disabled { opacity: 1; background: #394237; color: #a7b1a3; }

@media (max-width: 860px) {
  .assistant-panel { top: 108px; }
}
@media (max-width: 760px) {
  .assistant-launcher { --orb-size: 56px; right: max(12px, env(safe-area-inset-right, 0px)); }
  .assistant-panel {
    right: max(10px, env(safe-area-inset-right, 0px));
    bottom: max(10px, env(safe-area-inset-bottom, 0px));
    left: max(10px, env(safe-area-inset-left, 0px));
    width: auto;
  }
  .assistant-header { min-height: 56px; padding: 0 8px 0 13px; }
  .assistant-notice { margin-inline: 12px; }
  .assistant-thread { padding: 14px; }
  .assistant-composer { margin: 0 12px 12px; }
}
</style>
