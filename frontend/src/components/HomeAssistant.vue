<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import HomeOrb from './HomeOrb.vue'

const modelNames = ['deepseek', 'gpt'] as const
type ChatModel = typeof modelNames[number]

interface Shot {
  time: string
  title: string
  description: string
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  shots?: Shot[]
}

interface Conversation {
  id: string
  title: string
  model: ChatModel
  messages: Message[]
  draft: string
}

const conversations = ref<Conversation[]>([
  {
    id: 'perfume',
    title: '香水短片分镜',
    model: 'deepseek',
    draft: '',
    messages: [
      { id: 'perfume-request', role: 'user', text: '帮我构思一条 15 秒的香水短片，\n拆成三个镜头。' },
      {
        id: 'perfume-reply',
        role: 'assistant',
        text: '可以。用一束光串起三个镜头。',
        shots: [
          { time: '00–04 秒', title: '光掠过瓶身', description: '微距扫过瓶肩，勾出玻璃的轮廓。' },
          { time: '04–10 秒', title: '薄雾从瓶后掠过', description: '镜头缓慢推进，让光穿过雾面。' },
          { time: '10–15 秒', title: '产品定格', description: '瓶身停在画面中央，留出品牌名的位置。' },
        ],
      },
    ],
  },
  {
    id: 'product',
    title: '产品主图提示词',
    model: 'gpt',
    draft: '',
    messages: [
      { id: 'product-request', role: 'user', text: '给一张陶瓷杯主图写一段提示词。' },
      {
        id: 'product-reply',
        role: 'assistant',
        text: '奶白色陶瓷杯居中放在浅灰石面上。上午的侧光照出釉面细纹，镜头略低于杯口，背景留出干净的空间。',
      },
    ],
  },
])
const active = ref<Conversation>(conversations.value[0]!)
const open = shallowRef(false)
const historyOpen = shallowRef(false)
const launcher = useTemplateRef<HTMLButtonElement>('launcher')
const panel = useTemplateRef<HTMLElement>('panel')
const historyControl = useTemplateRef<HTMLElement>('historyControl')
const historyTrigger = useTemplateRef<HTMLButtonElement>('historyTrigger')
const thread = useTemplateRef<HTMLElement>('thread')
const composer = useTemplateRef<HTMLTextAreaElement>('composer')

function scrollToLatest() {
  void nextTick(() => {
    if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
  })
}

function closeChat() {
  historyOpen.value = false
  open.value = false
  launcher.value?.focus({ preventScroll: true })
}

async function toggleChat() {
  if (open.value) {
    closeChat()
    return
  }
  open.value = true
  scrollToLatest()
  await nextTick()
  panel.value?.focus({ preventScroll: true })
}

function closeHistoryOutside(event: PointerEvent) {
  if (historyOpen.value && event.target instanceof Node && !historyControl.value?.contains(event.target)) {
    historyOpen.value = false
  }
}

function onEscape(event: KeyboardEvent) {
  if (!open.value || event.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  if (historyOpen.value) {
    historyOpen.value = false
    historyTrigger.value?.focus({ preventScroll: true })
    return
  }
  closeChat()
}

function pickConversation(conversation: Conversation) {
  active.value = conversation
  historyOpen.value = false
  scrollToLatest()
  historyTrigger.value?.focus({ preventScroll: true })
}

function newConversation() {
  historyOpen.value = false
  active.value = { id: crypto.randomUUID(), title: '', model: active.value.model, messages: [], draft: '' }
  composer.value?.focus({ preventScroll: true })
}

function draftVideoPrompt() {
  active.value.draft = '把这三个镜头分别写成视频提示词。'
  composer.value?.focus({ preventScroll: true })
}

function send() {
  const conversation = active.value
  const text = conversation.draft.trim()
  if (!text) return
  conversation.messages.push({ id: crypto.randomUUID(), role: 'user', text })
  if (!conversation.title) conversation.title = Array.from(text.replace(/\s+/g, ' ')).slice(0, 26).join('')
  conversation.draft = ''
  conversations.value = [conversation, ...conversations.value.filter((item) => item.id !== conversation.id)]
  scrollToLatest()
}

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  send()
}

onMounted(() => document.addEventListener('pointerdown', closeHistoryOutside, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeHistoryOutside, true))
</script>

<template>
  <div class="home-assistant" @keydown.esc="onEscape">
    <HomeOrb />
    <button
      ref="launcher"
      class="home-assistant-launcher home-chat-orb"
      type="button"
      aria-label="Bubu AI 助手"
      aria-controls="home-assistant-panel"
      :aria-expanded="open"
      @click="toggleChat"
    ></button>

    <section v-show="open" id="home-assistant-panel" ref="panel" class="assistant-panel" role="dialog" aria-labelledby="home-assistant-title" tabindex="-1">
      <header class="assistant-header">
        <div class="assistant-identity">
          <span class="assistant-logo"><img src="/favicon.svg?v=bubu-2" alt="" width="21" height="21" /></span>
          <h2 id="home-assistant-title">Bubu AI 助手</h2>
        </div>
        <div class="assistant-actions">
          <div ref="historyControl" class="assistant-conversations">
            <button class="assistant-new" type="button" @click="newConversation">新对话</button>
            <button
              ref="historyTrigger"
              class="assistant-history-trigger"
              type="button"
              aria-label="历史对话"
              aria-controls="home-assistant-history"
              :aria-expanded="historyOpen"
              @click="historyOpen = !historyOpen"
            >
              <span class="assistant-chevron" aria-hidden="true"></span>
            </button>
            <section v-if="historyOpen" id="home-assistant-history" class="assistant-history" aria-label="历史对话列表">
              <h3>历史对话</h3>
              <button
                v-for="conversation in conversations"
                :key="conversation.id"
                class="assistant-history-row"
                :class="{ 'is-current': conversation.id === active.id }"
                :aria-current="conversation.id === active.id ? 'true' : undefined"
                type="button"
                @click="pickConversation(conversation)"
              >
                <strong>{{ conversation.title }}</strong>
                <span v-if="conversation.messages.length > 1">{{ conversation.messages.at(-1)?.text }}</span>
              </button>
            </section>
          </div>
          <button class="assistant-close" type="button" aria-label="关闭对话框" @click="closeChat">
            <span aria-hidden="true"></span>
          </button>
        </div>
      </header>

      <div ref="thread" class="assistant-thread" role="log" aria-label="聊天消息">
        <p v-if="!active.messages.length" class="assistant-empty">有什么想做的画面？</p>
        <article
          v-for="message in active.messages"
          :key="message.id"
          class="assistant-message"
          :class="{ 'is-user': message.role === 'user' }"
          :aria-label="message.role === 'user' ? '我' : 'Bubu AI 助手'"
        >
          <p>{{ message.text }}</p>
          <template v-if="message.shots">
            <ol class="assistant-shots" aria-label="短片分镜">
              <li v-for="shot in message.shots" :key="shot.time">
                <span class="assistant-shot-time">{{ shot.time }}</span>
                <div><strong>{{ shot.title }}</strong><p>{{ shot.description }}</p></div>
              </li>
            </ol>
            <button class="assistant-follow-up" type="button" @click="draftVideoPrompt">
              写成视频提示词<span aria-hidden="true">→</span>
            </button>
          </template>
        </article>
      </div>

      <form class="assistant-footer" @submit.prevent="send">
        <div class="assistant-composer">
          <textarea
            ref="composer"
            v-model="active.draft"
            placeholder="输入消息或提示词…"
            aria-label="输入消息或提示词"
            rows="2"
            @keydown="onComposerKeydown"
          ></textarea>
          <div class="assistant-composer-actions">
            <label class="assistant-model">
              <select v-model="active.model" aria-label="选择模型">
                <option v-for="model in modelNames" :key="model" :value="model">{{ model }}</option>
              </select>
              <span class="assistant-chevron" aria-hidden="true"></span>
            </label>
            <button class="assistant-send" type="submit" aria-label="发送消息" :disabled="!active.draft.trim()">
              <span aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.home-assistant {
  --launcher-size: 68px;
  --launcher-base-bottom: 16px;
  --launcher-right: calc(10px + var(--launcher-size) / 2 + env(safe-area-inset-right, 0px));
  --launcher-bottom: calc(var(--launcher-base-bottom) + 3 * var(--launcher-size) + env(safe-area-inset-bottom, 0px));
  --assistant-accent: var(--bubu-brand);
  --assistant-text: #f2f0e6;
  --assistant-muted: #b1b7a8;
  --assistant-panel: #191c17;
  --assistant-border: #414a39;
  position: fixed;
  right: var(--launcher-right);
  bottom: var(--launcher-bottom);
  z-index: 60;
  width: var(--launcher-size);
  color-scheme: dark;
}

.home-assistant-launcher {
  position: absolute;
  inset: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}

.home-assistant button:focus-visible, .assistant-model select:focus-visible {
  outline: 2px solid var(--assistant-accent);
  outline-offset: 2px;
}

.assistant-panel {
  --panel-right: calc(var(--launcher-right) + var(--launcher-size) + 24px);
  --panel-bottom: max(12px, calc(var(--launcher-bottom) - 74px));
  position: fixed;
  right: var(--panel-right);
  bottom: var(--panel-bottom);
  display: flex;
  flex-direction: column;
  width: min(464px, calc(100vw - var(--panel-right) - 12px));
  height: min(612px, calc(100dvh - var(--panel-bottom) - 104px));
  border: 1px solid var(--assistant-border);
  border-radius: 22px;
  outline: 0;
  background: var(--assistant-panel);
  color: var(--assistant-text);
  box-shadow: 0 26px 70px #000a, 0 4px 14px #0005;
}

.assistant-panel::after {
  position: absolute;
  right: -6px;
  bottom: calc(var(--launcher-bottom) + var(--launcher-size) / 2 - var(--panel-bottom));
  width: 11px;
  height: 11px;
  transform: translateY(50%) rotate(45deg);
  border-top: 1px solid var(--assistant-border);
  border-right: 1px solid var(--assistant-border);
  background: var(--assistant-panel);
  content: '';
}

.assistant-header, .assistant-identity, .assistant-actions, .assistant-conversations {
  display: flex;
  align-items: center;
}

.assistant-header {
  flex: none;
  justify-content: space-between;
  gap: 10px;
  height: 67px;
  padding: 0 15px 0 19px;
  border-bottom: 1px solid #33382e;
}

.assistant-identity { min-width: 0; gap: 10px; }
.assistant-logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid #3d4735;
  border-radius: 11px;
  background: #272f22;
}
.assistant-identity h2 {
  overflow: hidden;
  margin: 0;
  font-size: 18px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.assistant-actions { flex: none; gap: 6px; }
.assistant-conversations {
  position: relative;
  border: 1px solid #404738;
  border-radius: 10px;
  background: #22271f;
}
.assistant-new, .assistant-history-trigger, .assistant-close {
  display: grid;
  place-items: center;
  height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #e8eade;
  cursor: pointer;
}
.assistant-new {
  padding-inline: 11px;
  border-radius: 9px 0 0 9px;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.assistant-history-trigger {
  width: 34px;
  border-left: 1px solid #404738;
  border-radius: 0 9px 9px 0;
}
.assistant-new:hover, .assistant-history-trigger:hover, .assistant-history-trigger[aria-expanded="true"] {
  background: #333b2e;
}
.assistant-chevron {
  display: block;
  width: 7px;
  height: 7px;
  margin-top: -3px;
  transform: rotate(45deg);
  border-right: 1.6px solid currentColor;
  border-bottom: 1.6px solid currentColor;
}
.assistant-history-trigger[aria-expanded="true"] .assistant-chevron {
  margin-top: 3px;
  transform: rotate(225deg);
}
.assistant-close { width: 34px; border-radius: 8px; color: #bfc5b7; }
.assistant-close:hover { background: #2c3328; }
.assistant-close > span { position: relative; width: 16px; height: 16px; }
.assistant-close > span::before, .assistant-close > span::after {
  position: absolute;
  top: 7px;
  left: 1px;
  width: 14px;
  height: 1.5px;
  border-radius: 2px;
  background: currentColor;
  content: '';
}
.assistant-close > span::before { transform: rotate(45deg); }
.assistant-close > span::after { transform: rotate(-45deg); }

.assistant-history {
  position: absolute;
  z-index: 2;
  top: calc(100% + 9px);
  right: -1px;
  display: grid;
  gap: 5px;
  width: min(265px, calc(100vw - 90px));
  max-height: min(310px, 48dvh);
  overflow: auto;
  padding: 8px;
  border: 1px solid #4b5842;
  border-radius: 12px;
  background: #22271f;
  box-shadow: 0 12px 32px #0008;
}
.assistant-history h3 {
  margin: 4px 6px;
  color: var(--assistant-muted);
  font-size: 12px;
  font-weight: 550;
}
.assistant-history-row {
  display: grid;
  gap: 3px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #3a4435;
  border-radius: 8px;
  background: #272e24;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.assistant-history-row:hover, .assistant-history-row.is-current { background: #313d2a; }
.assistant-history-row.is-current { border-color: #697f51; }
.assistant-history-row strong, .assistant-history-row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.assistant-history-row strong { font-size: 14px; font-weight: 600; }
.assistant-history-row span { color: var(--assistant-muted); font-size: 12px; }

.assistant-thread {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 19px;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 20px 19px 16px;
  font-size: 14px;
  line-height: 1.64;
  scrollbar-width: thin;
  scrollbar-color: #4b5941 transparent;
}
.assistant-empty {
  margin: auto;
  color: var(--assistant-muted);
  font-size: 15px;
}
.assistant-message { flex: none; min-width: 0; }
.assistant-message > p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.assistant-message.is-user {
  align-self: flex-end;
  max-width: 86%;
  padding: 10px 13px;
  border: 1px solid #414c36;
  border-radius: 15px 15px 5px 15px;
  background: #293325;
}
.assistant-shots {
  position: relative;
  margin: 11px 0 0;
  padding: 4px 12px 4px 24px;
  border: 1px solid #353b30;
  border-radius: 12px;
  background: #20241d;
  list-style: none;
}
.assistant-shots::before {
  position: absolute;
  top: 22px;
  bottom: 41px;
  left: 12px;
  width: 1px;
  background: #506044;
  content: '';
}
.assistant-shots li {
  position: relative;
  display: grid;
  grid-template-columns: 75px minmax(0, 1fr);
  gap: 9px;
  padding: 8px 0;
}
.assistant-shots li + li { border-top: 1px solid #353b30; }
.assistant-shots li::before {
  position: absolute;
  top: 15px;
  left: -14px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #b2e978;
  box-shadow: 0 0 0 2px #20241d;
  content: '';
}
.assistant-shot-time {
  margin-top: 2px;
  color: #d7e3c7;
  font: 500 12px/21px 'Cascadia Mono', Consolas, monospace;
  white-space: nowrap;
}
.assistant-shots strong { font-size: 14px; font-weight: 650; }
.assistant-shots p { margin: 0; color: var(--assistant-muted); font-size: 13px; }
.assistant-follow-up {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  margin-top: 12px;
  padding: 0 10px;
  border: 1px solid #3c4535;
  border-radius: 8px;
  background: #22271f;
  color: #e3ead7;
  font-size: 13px;
  cursor: pointer;
}
.assistant-follow-up:hover { background: #313a2b; }

.assistant-footer { flex: none; padding: 12px 16px 16px; border-top: 1px solid #33382e; }
.assistant-composer {
  display: grid;
  gap: 7px;
  padding: 10px;
  border: 1px solid #4a5641;
  border-radius: 14px;
  background: #242a21;
}
.assistant-composer:focus-within { border-color: #839767; }
.assistant-composer textarea {
  width: 100%;
  padding: 0 2px;
  border: 0;
  outline: 0;
  resize: none;
  background: transparent;
  color: var(--assistant-text);
  font: inherit;
  font-size: 14px;
  line-height: 20px;
}
.assistant-composer textarea::placeholder { color: #a5aa9f; }
.assistant-composer-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.assistant-model { position: relative; display: inline-flex; align-items: center; }
.assistant-model select {
  appearance: none;
  height: 36px;
  padding: 0 31px 0 11px;
  border: 1px solid #495541;
  border-radius: 9px;
  background: #2b3427;
  color: #e7edde;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.assistant-model .assistant-chevron { position: absolute; right: 12px; color: #c5cfba; pointer-events: none; }
.assistant-send {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: var(--assistant-accent);
  color: #17230d;
  cursor: pointer;
}
.assistant-send:hover:enabled { background: #ceff88; }
.assistant-send:disabled { background: #3a4731; color: #aab39f; cursor: default; }
.assistant-send > span {
  width: 20px;
  height: 20px;
  background: currentColor;
  clip-path: polygon(
    50% 8%, 88% 46%, 80% 54%, 56% 30%, 56% 92%,
    44% 92%, 44% 30%, 20% 54%, 12% 46%
  );
}

@media (max-width: 850px) {
  .home-assistant { --launcher-size: 56px; --launcher-base-bottom: 12px; }
}
@media (max-width: 740px), (max-height: 560px) {
  .assistant-panel {
    --panel-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    height: min(612px, calc(100dvh - var(--panel-bottom) - 70px));
  }
}
@media (max-width: 740px) {
  .assistant-panel { --panel-right: calc(12px + env(safe-area-inset-right, 0px)); }
  .assistant-panel::after { display: none; }
  .assistant-header { height: 59px; padding-inline: 12px; }
  .assistant-identity { gap: 8px; }
  .assistant-identity h2 { font-size: 16px; }
  .assistant-logo { width: 32px; height: 32px; }
  .assistant-thread { padding: 16px 13px 13px; }
  .assistant-footer { padding: 9px 11px 11px; }
  .assistant-shots li { grid-template-columns: 66px minmax(0, 1fr); gap: 7px; }
}
@media (max-height: 500px) {
  .home-assistant { --launcher-size: 48px; }
}
</style>
