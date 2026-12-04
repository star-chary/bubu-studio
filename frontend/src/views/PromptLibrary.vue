<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { getPrompts, type LibraryPrompt } from '../api/promptLibrary'
import PromptCard from '../components/PromptCard.vue'

const items = ref<LibraryPrompt[]>([])
const query = ref(''), appliedQuery = ref(''), error = ref('')
const loading = ref(false), hasMore = ref(false)
let controller: AbortController | undefined
let request = 0
let nextOffset = 0
async function load(append = false) {
  controller?.abort()
  controller = new AbortController()
  const current = ++request
  loading.value = true; error.value = ''
  try {
    const offset = append ? nextOffset : 0
    const result = await getPrompts(appliedQuery.value, offset, controller.signal)
    if (current !== request) return
    if (append) {
      const existing = new Set(items.value.map((item) => item.id))
      items.value.push(...result.prompts.filter((item) => !existing.has(item.id)))
    } else items.value = result.prompts
    nextOffset = offset + result.prompts.length
    hasMore.value = result.hasMore
  } catch (cause) {
    if (current === request) error.value = cause instanceof Error && cause.name !== 'AbortError' ? cause.message : '提示词加载失败，请重试。'
  } finally { if (current === request) loading.value = false }
}
function search() { appliedQuery.value = query.value.trim(); items.value = []; hasMore.value = false; void load() }
onMounted(() => void load())
onBeforeUnmount(() => { request++; controller?.abort() })
</script>

<template>
  <main class="prompt-page">
    <div class="prompt-content">
      <div class="prompt-masthead">
        <div class="page-title">
          <span class="title-sparkle" aria-hidden="true">✦</span>
          <h1>提示词</h1>
          <p>收集灵感，找到下一张想创作的图片。</p>
        </div>
        <form class="search" role="search" @submit.prevent="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
          <label class="sr-only" for="prompt-search">搜索提示词</label>
          <input id="prompt-search" v-model="query" maxlength="100" placeholder="搜索提示词或标题" autocomplete="off" />
          <button type="submit" :disabled="loading">搜索</button>
        </form>
      </div>
      <div class="collection-heading"><h2>{{ appliedQuery ? '搜索结果' : '全部提示词' }}</h2><span aria-hidden="true"></span></div>
      <div v-if="error" class="state" role="alert"><p>{{ error }}</p><button type="button" @click="load()">重新加载</button></div>
      <p v-else-if="loading && !items.length" class="state" role="status">正在加载提示词…</p>
      <div v-else-if="!items.length" class="state"><p>{{ appliedQuery ? '没有找到匹配的提示词。' : '还没有提示词。' }}</p></div>
      <div v-if="items.length" class="prompt-grid"><PromptCard v-for="item in items" :key="item.id" :prompt="item" /></div>
      <button v-if="hasMore && !error" class="load-more" type="button" :disabled="loading" @click="load(true)">{{ loading ? '正在加载…' : '加载更多' }}</button>
    </div>
  </main>
</template>

<style scoped>
.prompt-page { width: 100%; height: 100%; overflow-y: auto; background: #0d0e0d; color: #f4f2e8; }
.prompt-page::-webkit-scrollbar { width: 6px; }
.prompt-page::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--bubu-brand); }
.prompt-page::-webkit-scrollbar-track { background: transparent; }
.prompt-page::-webkit-scrollbar-button { display: none; }
@supports not selector(::-webkit-scrollbar) { .prompt-page { scrollbar-color: var(--bubu-brand) transparent; scrollbar-width: thin; } }
.prompt-content { max-width: 1530px; margin: 0 auto; padding: clamp(48px, 5vw, 72px) clamp(24px, 4vw, 64px) 80px; }
.prompt-masthead { display: flex; align-items: flex-end; justify-content: space-between; gap: 36px; }
.page-title { min-width: 0; }
.title-sparkle { display: block; margin-bottom: 12px; background: linear-gradient(140deg, #ffb36e, #f4a2cb); background-clip: text; color: transparent; font-size: 30px; line-height: 1; }
.page-title h1 { margin: 0 0 12px; color: #f4f2e8; font-size: clamp(40px, 4vw, 60px); font-weight: 700; letter-spacing: -.05em; line-height: 1.15; }
.page-title p { margin: 0; color: #a5a69d; font-size: 14px; line-height: 1.7; }
.search { display: flex; align-items: center; gap: 12px; width: min(430px, 100%); height: 52px; padding: 0 6px 0 17px; border: 1px solid #41463b; border-radius: 999px; background: #181b16; }
.search:focus-within { border-color: #a2c579; }
.search svg { width: 19px; height: 19px; flex: none; color: #a1a79a; }
.search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #f4f2e8; font: inherit; font-size: 14px; }
.search input::placeholder { color: #92988d; }
.search button { min-height: 38px; padding: 8px 19px; border: 0; border-radius: 999px; background: var(--bubu-brand); color: #141710; font-size: 13px; font-weight: 600; cursor: pointer; }
.search button:hover:not(:disabled) { background: #ceff87; }
.load-more, .state button { padding: 10px 18px; border: 1px solid #4b5045; border-radius: 999px; background: #20231d; color: #eceee5; font-size: 13px; cursor: pointer; }
.load-more:hover:not(:disabled), .state button:hover { border-color: #8a9b7c; background: #292e24; }
.collection-heading { display: flex; align-items: center; gap: 20px; margin: 54px 0 24px; }
.collection-heading h2 { flex: none; margin: 0; color: #edeee4; font-size: 19px; font-weight: 600; }
.collection-heading span { height: 1px; flex: 1; background: #30352c; }
.prompt-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
.state { margin: 0; padding: 38px 24px; border: 1px dashed #3b4036; border-radius: 18px; color: #a5a99e; font-size: 14px; }
.state p { margin: 0 0 16px; }
.state p:last-child { margin-bottom: 0; }
.load-more { display: block; margin: 32px auto 0; }
.search button:focus-visible, .load-more:focus-visible, .state button:focus-visible { outline: 2px solid var(--bubu-brand); outline-offset: 3px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 900px) { .prompt-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 700px) {
  .prompt-content { padding: 35px 20px 56px; }
  .prompt-masthead { align-items: stretch; flex-direction: column; gap: 24px; }
  .title-sparkle { margin-bottom: 10px; font-size: 24px; }
  .page-title h1 { font-size: 38px; }
  .search { width: 100%; }
  .collection-heading { margin: 36px 0 20px; }
}
</style>
