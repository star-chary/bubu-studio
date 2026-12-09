<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import AccountControl from '../components/AccountControl.vue'
import HomeCursorTrail from '../components/HomeCursorTrail.vue'
import McpConnectDialog from '../components/McpConnectDialog.vue'
import HomePage from './HomePage.vue'
import PromptLibrary from './PromptLibrary.vue'

const DonationDialog = defineAsyncComponent(() => import('../components/DonationDialog.vue'))

withDefaults(defineProps<{ authenticated?: boolean; serviceError?: string; sessionNotice?: string }>(), {
  authenticated: false, serviceError: '', sessionNotice: '',
})
const emit = defineEmits<{ login: []; retry: [] }>()
const viewFromURL = () => new URLSearchParams(location.search).get('view') === 'prompts' ? 'prompts' : 'home'
const view = ref<'home' | 'prompts'>(viewFromURL())
const showMcpConnect = shallowRef(false)
const showDonation = shallowRef(false)
function loginForDonation() {
  showDonation.value = false
  emit('login')
}
function select(next: 'home' | 'prompts') {
  if (view.value === next) return
  history.pushState(null, '', next === 'prompts' ? '/?view=prompts' : '/')
  view.value = next
}
function onPopState() { view.value = viewFromURL() }
onMounted(() => window.addEventListener('popstate', onPopState))
onBeforeUnmount(() => window.removeEventListener('popstate', onPopState))
</script>

<template>
  <div class="public-shell">
    <header class="public-header">
      <a class="brand" href="/" aria-label="Bubu 首页" @click.prevent="select('home')">
        <img src="/favicon.svg?v=bubu-2" alt="" width="36" height="36" /><span class="brand-name">Bubu</span>
      </a>
      <nav class="public-nav" aria-label="主导航">
        <a href="/" :aria-current="view === 'home' ? 'page' : undefined" @click.prevent="select('home')">首页</a>
        <a href="/?view=prompts" :aria-current="view === 'prompts' ? 'page' : undefined" @click.prevent="select('prompts')">提示词</a>
        <a href="/about/">关于</a>
        <button type="button" aria-haspopup="dialog" :aria-expanded="showMcpConnect" @click="showMcpConnect = true">MCP 连接</button>
        <button class="donation-entry" type="button" aria-haspopup="dialog" :aria-expanded="showDonation" @click="showDonation = true">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M12 20S3.5 15.1 3.5 9.1a4.3 4.3 0 0 1 8.5-1 4.3 4.3 0 0 1 8.5 1C20.5 15.1 12 20 12 20Z" /></svg>
          打赏
        </button>
      </nav>
      <div class="public-account">
        <AccountControl v-if="authenticated" />
        <button v-else class="sign-in-button" type="button" @click="emit('login')">登录 / 注册</button>
      </div>
    </header>
    <div class="public-page">
      <HomePage v-if="view === 'home'" :authenticated="authenticated" :service-error="serviceError" :session-notice="sessionNotice" @login="emit('login')" @retry="emit('retry')" />
      <PromptLibrary v-else />
    </div>
    <HomeCursorTrail v-if="view === 'home' && !showMcpConnect && !showDonation" />
    <McpConnectDialog v-if="showMcpConnect" @close="showMcpConnect = false" />
    <DonationDialog v-if="showDonation" :authenticated="authenticated" @close="showDonation = false" @login="loginForDonation" />
  </div>
</template>

<style scoped>
.public-shell { display: flex; flex-direction: column; width: 100%; height: 100%; height: 100dvh; min-height: 0; background: #0d0e0d; color: #f3f1e8; }
.public-header { display: flex; flex: 0 0 90px; align-items: center; gap: clamp(30px, 5vw, 76px); margin: 0 clamp(24px, 4vw, 64px); border-bottom: 1px solid #33352f; }
.brand { display: inline-flex; flex: none; align-items: center; gap: 10px; padding: 0; color: #f5f3e9; text-decoration: none; }
.brand-name { font-size: 26px; font-weight: 700; letter-spacing: -.06em; }
.public-nav { display: flex; align-self: stretch; align-items: stretch; gap: clamp(22px, 3.5vw, 56px); }
.public-nav a, .public-nav button { position: relative; display: inline-flex; align-items: center; padding: 0 2px; border: 0; background: transparent; color: #a7a79f; font-size: 15px; font-weight: 500; text-decoration: none; white-space: nowrap; cursor: pointer; transition: color 160ms ease; }
.public-nav a:hover, .public-nav button:hover, .public-nav a[aria-current="page"] { color: #f5f3e9; }
.public-nav .donation-entry { gap: 5px; color: var(--bubu-brand); }
.public-nav .donation-entry:hover { color: #d8ffab; }
.public-nav a[aria-current="page"]::after { position: absolute; right: 0; bottom: 0; left: 0; height: 3px; background: var(--bubu-brand); content: ''; }
.public-account { min-width: 0; margin-left: auto; }
.public-header :deep(.account-control > button) { padding: 9px 13px; border-color: #595b54; border-radius: 999px; background: transparent; color: #f1efe5; }
.public-header :deep(.account-control > button:hover:not(:disabled)) { border-color: #a8aa9f; background: #22241f; }
.public-header :deep(.account-control .credit-pill) { border-color: transparent; background: transparent; color: #f1efe5; font-weight: 600; }
.sign-in-button { padding: 10px 16px; border: 1px solid #777970; border-radius: 999px; background: transparent; color: #f1efe5; font-size: 13px; white-space: nowrap; cursor: pointer; }
.sign-in-button:hover { background: #22241f; }
.public-page { flex: 1; min-width: 0; min-height: 0; }
.brand:focus-visible, .public-nav a:focus-visible, .public-nav button:focus-visible, .sign-in-button:focus-visible { outline: 2px solid #f1efe5; outline-offset: 4px; }
@media (max-width: 700px) {
  .public-header { display: grid; flex-basis: auto; grid-template-columns: 1fr auto; gap: 0; margin: 0 20px; padding-top: 12px; }
  .brand-name { font-size: 22px; }
  .brand img { width: 31px; height: 31px; }
  .public-account { grid-column: 2; grid-row: 1; }
  .public-nav { grid-column: 1 / -1; grid-row: 2; gap: clamp(14px, 4.3vw, 30px); min-width: 0; height: 48px; }
  .public-nav a, .public-nav button { font-size: 13px; }
  .public-header :deep(.account-control > button) { padding: 7px 10px; }
}
@media (max-width: 360px) {
  .public-header { margin-inline: 16px; }
}
@media (prefers-reduced-motion: reduce) { .public-nav a, .public-nav button { transition: none; } }
</style>
