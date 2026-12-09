<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import { formatDate } from './api'
import { addPaymentCode, channelLabel, formatAmount, listPaymentCodes, paymentCodeImageURL, replacePaymentCode, setPaymentCodeEnabled } from './donations'
import type { DonationPaymentCode } from './donations'

const editor = useTemplateRef<HTMLDialogElement>('editor')
const imageInput = useTemplateRef<HTMLInputElement>('imageInput')
const codes = shallowRef<DonationPaymentCode[]>([])
const channel = shallowRef<DonationPaymentCode['channel']>('wechat')
const visibleCodes = computed(() => codes.value
  .filter(code => code.channel === channel.value)
  .sort((a, b) => (a.amountCents ?? Infinity) - (b.amountCents ?? Infinity)))
const maxImageBytes = shallowRef(5 * 1024 * 1024)
const editing = shallowRef<DonationPaymentCode | null>(null)
const mode = shallowRef<'fixed' | 'custom'>('fixed')
const amount = shallowRef('')
const image = shallowRef<File | null>(null)
const loading = shallowRef(false)
const saving = shallowRef(false)
const changing = shallowRef(false)
const error = shallowRef('')
const editorError = shallowRef('')
const notice = shallowRef('')

const amountName = (cents: number | null) => cents === null ? '自定义金额' : formatAmount(cents)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await listPaymentCodes()
    codes.value = result.codes
    maxImageBytes.value = result.maxImageBytes
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '收款码配置读取失败。'
  } finally { loading.value = false }
}

function edit(code: DonationPaymentCode | null = null) {
  editing.value = code
  mode.value = 'fixed'
  amount.value = ''
  image.value = null
  editorError.value = ''
  if (imageInput.value) imageInput.value.value = ''
  editor.value?.showModal()
}

function chooseImage(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0] ?? null
  editorError.value = ''
  if (file && file.size > maxImageBytes.value) {
    input.value = ''
    image.value = null
    editorError.value = `收款码图片最大支持 ${maxImageBytes.value / 1024 / 1024} MB。`
    return
  }
  image.value = file
}

function replaceInList(code: DonationPaymentCode) {
  codes.value = [...codes.value.filter(item => item.id !== code.id), code]
}

async function save() {
  if (saving.value || !image.value) return
  let cents: number | null = null
  if (!editing.value && mode.value === 'fixed') {
    const raw = amount.value.trim()
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
      editorError.value = '请输入档位金额，最多两位小数。'
      return
    }
    const [yuan = '', fraction = ''] = raw.split('.')
    cents = Number(yuan + fraction.padEnd(2, '0'))
    if (!Number.isSafeInteger(cents) || cents < 1) {
      editorError.value = '档位金额必须大于零。'
      return
    }
  }
  saving.value = true
  editorError.value = ''
  try {
    const code = editing.value
      ? await replacePaymentCode(editing.value, image.value)
      : await addPaymentCode(channel.value, cents, image.value)
    replaceInList(code)
    notice.value = `已保存${channelLabel[code.channel]}的${amountName(code.amountCents)}收款码。`
    editor.value?.close()
  } catch (cause) {
    editorError.value = cause instanceof Error ? cause.message : '收款码保存失败。'
  } finally { saving.value = false }
}

async function toggle(code: DonationPaymentCode) {
  if (changing.value) return
  changing.value = true
  error.value = ''
  try {
    const updated = await setPaymentCodeEnabled(code, !code.enabled)
    replaceInList(updated)
    notice.value = updated.enabled ? '收款码已启用。' : '收款码已停用。'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '收款码状态更新失败。'
  } finally { changing.value = false }
}

onMounted(load)
</script>

<template>
  <main class="users-page">
    <div class="page-heading">
      <div>
        <h1>收款码配置</h1>
        <p class="muted">按付款渠道配置固定金额和自定义金额的收款码。用户端展示已启用的配置。</p>
      </div>
    </div>
    <p v-if="notice" class="notice success" role="status">{{ notice }}</p>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <section class="user-card" aria-label="渠道收款码">
      <div class="table-toolbar">
        <div class="channel-switch" role="group" aria-label="选择收款渠道">
          <button v-for="(label, key) in channelLabel" :key="key" class="secondary" type="button"
            :aria-pressed="channel === key" @click="channel = key">{{ label }}</button>
        </div>
        <button class="primary" type="button" :disabled="loading || changing" @click="edit()">新增收款码</button>
      </div>
      <div v-if="loading" class="empty-state" role="status">正在读取收款码…</div>
      <div v-else-if="!visibleCodes.length" class="empty-state">
        <strong>{{ channelLabel[channel] }}暂无收款码</strong>
        <button v-if="error" class="secondary" type="button" @click="load">重新加载</button>
      </div>
      <div v-else class="table-scroll">
        <table>
          <thead><tr><th>打赏金额</th><th>收款码</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="code in visibleCodes" :key="code.id">
              <td><strong>{{ amountName(code.amountCents) }}</strong></td>
              <td><a class="code-preview" :href="paymentCodeImageURL(code)" target="_blank" rel="noopener">
                <img :src="paymentCodeImageURL(code)" :alt="`${channelLabel[code.channel]} ${amountName(code.amountCents)}收款码`" loading="lazy">
                查看原图
              </a></td>
              <td><span class="state-badge" :class="code.enabled ? 'active' : 'disabled'">{{ code.enabled ? '已启用' : '已停用' }}</span></td>
              <td class="date-cell">{{ formatDate(code.updatedAt) }}</td>
              <td>
                <div class="row-actions">
                  <button class="text-button" type="button" :disabled="changing" @click="edit(code)">更换图片</button>
                  <button class="text-button" type="button" :disabled="changing" @click="toggle(code)">{{ code.enabled ? '停用' : '启用' }}</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <dialog ref="editor" class="code-editor" aria-labelledby="edit-code-title" @cancel="saving && $event.preventDefault()">
      <header class="editor-heading">
        <div>
          <h2 id="edit-code-title">{{ editing ? '更换收款码图片' : '新增收款码' }}</h2>
          <p class="muted">{{ channelLabel[channel] }}{{ editing ? ` · ${amountName(editing.amountCents)}` : '' }}</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭收款码配置" :disabled="saving" @click="editor?.close()">×</button>
      </header>
      <form class="editor-form" @submit.prevent="save">
        <template v-if="!editing">
          <label for="donation-code-mode">金额类型</label>
          <select id="donation-code-mode" v-model="mode" :disabled="saving">
            <option value="fixed">固定金额</option>
            <option value="custom">自定义金额</option>
          </select>
          <template v-if="mode === 'fixed'">
            <label for="donation-code-amount">打赏金额（元）</label>
            <input id="donation-code-amount" v-model="amount" type="text" inputmode="decimal" maxlength="20" placeholder="例如 5.00" required :disabled="saving">
            <p class="muted form-hint">请上传已在收款应用里设置为该金额的二维码。</p>
          </template>
          <p v-else class="muted form-hint">请上传一张未设置金额的收款码，用户可自行输入付款金额。</p>
        </template>
        <label for="donation-code-image">收款码图片</label>
        <label class="code-file" for="donation-code-image" :class="{ disabled: saving }">
          <span class="secondary" aria-hidden="true">选择图片</span>
          <span class="file-name" aria-live="polite">{{ image?.name || '未选择文件' }}</span>
          <input id="donation-code-image" ref="imageInput" type="file" accept="image/png,image/jpeg"
            aria-label="收款码图片" :disabled="saving" @change="chooseImage">
        </label>
        <p class="muted form-hint">支持 PNG、JPG，最大 5 MB。</p>
        <p v-if="editorError" class="notice error" role="alert">{{ editorError }}</p>
        <div class="editor-actions">
          <button class="secondary" type="button" :disabled="saving" @click="editor?.close()">取消</button>
          <button class="primary" type="submit" :disabled="saving || !image">{{ saving ? '正在保存…' : '保存收款码' }}</button>
        </div>
      </form>
    </dialog>
  </main>
</template>

<style scoped>
.channel-switch, .code-preview, .editor-heading, .editor-actions, .code-file { display: flex; align-items: center; gap: 9px; }
.channel-switch [aria-pressed="true"] { border-color: #9eaceb; background: #edf0fd; color: #294296; }
.code-preview { width: fit-content; font-size: 12px; color: #3655a9; white-space: nowrap; }
.code-preview img { display: block; width: 44px; height: 44px; padding: 2px; border: 1px solid #e0e5ee; border-radius: 6px; background: #fff; object-fit: contain; }
.code-editor { width: min(455px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); margin: auto; padding: 20px; overflow: auto; border: 1px solid #dce1eb; border-radius: 15px; background: #fff; color: #182a45; box-shadow: 0 22px 70px #19294654; }
.code-editor::backdrop { background: #111a2c80; }
.editor-heading { align-items: flex-start; justify-content: space-between; }
.editor-heading h2, .editor-heading p { margin: 0; }
.editor-heading p { margin-top: 5px; }
.editor-form { display: grid; gap: 8px; margin-top: 17px; }
.editor-form select { width: 100%; padding: 9px 11px; border: 1px solid #d6ddeb; border-radius: 8px; background: #fff; color: inherit; font: inherit; }
.editor-form .code-file { position: relative; min-width: 0; cursor: pointer; }
.code-file .file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.code-file:focus-within { outline: 2px solid #3e5cc5; outline-offset: 3px; border-radius: 8px; }
.code-file input { position: absolute; width: 1px; height: 1px; padding: 0; opacity: 0; }
.code-file.disabled { opacity: .6; cursor: default; }
.form-hint { margin: 0 0 3px; font-size: 13px; }
.editor-actions { justify-content: flex-end; margin-top: 10px; }
</style>
