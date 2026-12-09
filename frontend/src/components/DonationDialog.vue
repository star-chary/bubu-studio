<script setup lang="ts">
import { computed, nextTick, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { donationStatusLabel, listDonations, openDonation, submitDonation } from '../api/donations'
import type { DonationChannel, DonationChannelId, DonationPaymentOption, DonationRequest } from '../api/donations'

const { authenticated } = defineProps<{ authenticated: boolean }>()
const emit = defineEmits<{ close: []; login: [] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const paymentTitle = useTemplateRef<HTMLHeadingElement>('paymentTitle')
const proofTitle = useTemplateRef<HTMLHeadingElement>('proofTitle')
const request = shallowRef<DonationRequest | null>(null)
const channels = shallowRef<DonationChannel[]>([])
const channelId = shallowRef<DonationChannelId>('wechat')
const channel = computed(() => channels.value.find(item => item.id === channelId.value))
const step = shallowRef<'payment' | 'proof'>('payment')
const choice = shallowRef<number | 'custom' | null>(null)
const customAmount = shallowRef('')
const reportedAmount = shallowRef<string | null>(null)
const reportedChannel = shallowRef<DonationChannelId | null>(null)
const failedQR = shallowRef('')
const fixedCodes = computed(() => channel.value?.codes.filter(
  (code): code is DonationPaymentOption & { amountCents: number } => code.amountCents !== null,
) ?? [])
const customCode = computed(() => channel.value?.codes.find(code => code.amountCents === null))
const selectedCode = computed(() => {
  if (choice.value === 'custom') return customCode.value
  return fixedCodes.value.find(code => code.amountCents === choice.value)
})
const selectedAmount = computed(() => {
  if (choice.value === 'custom') return customAmount.value
  return selectedCode.value?.amountCents ? (selectedCode.value.amountCents / 100).toFixed(2) : ''
})
const proofAmount = computed({
  get: () => reportedAmount.value ?? selectedAmount.value,
  set: (value: string) => { reportedAmount.value = value },
})
const proofChannel = computed({
  get: () => reportedChannel.value ?? channelId.value,
  set: (value: DonationChannelId) => { reportedChannel.value = value },
})
const maxProofBytes = shallowRef(5 * 1024 * 1024)
const proof = shallowRef<File | null>(null)
const view = shallowRef<'application' | 'history'>('application')
const records = shallowRef<DonationRequest[]>([])
const historyOffset = shallowRef(0)
const hasMore = shallowRef(false)
const loading = shallowRef(false)
const saving = shallowRef(false)
const error = shallowRef('')
const copyStatus = shallowRef('')
const status = computed(() => request.value?.status)
const editable = computed(() => status.value === 'draft' || status.value === 'needs_info')
const amountCents = computed(() => {
  const value = proofAmount.value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return 0
  const [yuan = '', fraction = ''] = value.split('.')
  const cents = Number(yuan + fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : 0
})
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false })
const formatTier = (cents: number) => (cents / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })

function selectRequest(item: DonationRequest) {
  request.value = item
  channelId.value = item.channel || channels.value.find(candidate => candidate.codes.length)?.id || 'wechat'
  step.value = item.status === 'needs_info' ? 'proof' : 'payment'
  choice.value = null
  customAmount.value = ''
  reportedAmount.value = item.reportedCents ? (item.reportedCents / 100).toFixed(2) : null
  reportedChannel.value = item.channel ?? null
  failedQR.value = ''
  proof.value = null
  copyStatus.value = ''
  error.value = ''
  view.value = 'application'
}

function selectChannel(id: DonationChannelId) {
  channelId.value = id
  if (!selectedCode.value) {
    choice.value = null
    reportedAmount.value = null
  }
  failedQR.value = ''
  reportedChannel.value = null
}

function selectAmount(value: number | 'custom') {
  if (choice.value !== value || value === 'custom') reportedAmount.value = null
  choice.value = value
}

async function changeStep(next: 'payment' | 'proof') {
  step.value = next
  error.value = ''
  await nextTick()
  if (dialog.value) dialog.value.scrollTop = 0
  const heading = next === 'proof' ? proofTitle.value : paymentTitle.value
  heading?.focus({ preventScroll: true })
}

async function loadDraft() {
  if (!authenticated || loading.value || saving.value) return
  view.value = 'application'
  request.value = null
  loading.value = true
  error.value = ''
  try {
    const result = await openDonation()
    channels.value = result.channels
    maxProofBytes.value = result.maxProofBytes
    selectRequest(result.request)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '申请暂时无法打开，请重试。'
  } finally { loading.value = false }
}

async function showHistory(offset = 0) {
  if (loading.value || saving.value) return
  view.value = 'history'
  loading.value = true
  error.value = ''
  try {
    const result = await listDonations(offset)
    records.value = result.requests
    historyOffset.value = offset
    hasMore.value = result.hasMore
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '打赏记录暂时无法读取，请重试。'
  } finally { loading.value = false }
}

function returnToApplication() {
  view.value = 'application'
  error.value = ''
  if (!request.value) void loadDraft()
}

function chooseProof(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0] ?? null
  error.value = ''
  if (file && file.size > maxProofBytes.value) {
    input.value = ''
    proof.value = null
    error.value = `图片最大支持 ${maxProofBytes.value / 1024 / 1024} MB。`
    return
  }
  proof.value = file
}

async function copyCode() {
  if (!request.value) return
  try {
    await navigator.clipboard.writeText(request.value.remarkCode)
    copyStatus.value = '已复制'
  } catch { copyStatus.value = '请选中备注码复制。' }
}

async function submit() {
  if (!authenticated || !request.value || !proof.value || !amountCents.value || saving.value || !editable.value) return
  saving.value = true
  error.value = ''
  try { selectRequest(await submitDonation(request.value, proofChannel.value, amountCents.value, proof.value)) }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '提交结果暂时无法确认，请查看我的打赏。' }
  finally { saving.value = false }
}

onMounted(() => dialog.value?.showModal())
watch(() => authenticated, (isAuthenticated) => {
  if (isAuthenticated) void loadDraft()
  else {
    request.value = null
    records.value = []
    proof.value = null
  }
}, { immediate: true })
</script>

<template>
  <dialog ref="dialog" class="donation-dialog" :class="{ 'login-gate': !authenticated }" aria-labelledby="donation-title"
    @close="emit('close')" @cancel="saving && $event.preventDefault()">
    <header class="dialog-heading">
      <h2 id="donation-title">{{ authenticated ? '打赏 Bubu' : '请先登录' }}</h2>
      <button class="close-button" type="button" aria-label="关闭打赏" :disabled="saving" @click="dialog?.close()">×</button>
    </header>

    <template v-if="!authenticated">
      <p class="description">登录后即可打赏。付款凭证和审核发放的积分会关联到你的 Bubu 账号。</p>
      <div class="dialog-actions">
        <button class="quiet-button" type="button" @click="dialog?.close()">取消</button>
        <button class="primary-button" type="button" @click="emit('login')">去登录</button>
      </div>
    </template>

    <template v-else>
      <div class="dialog-nav">
        <span class="status-chip" v-if="view === 'application' && status">{{ donationStatusLabel[status] }}</span>
        <h3 v-else-if="view === 'history'">我的打赏</h3>
        <button v-if="view === 'application'" class="quiet-button" type="button" :disabled="loading || saving" @click="showHistory()">我的打赏</button>
        <button v-else class="quiet-button" type="button" :disabled="loading" @click="returnToApplication">返回申请</button>
      </div>
      <p v-if="loading" class="description" role="status">正在读取打赏信息…</p>
      <div v-else-if="view === 'history'" class="history">
        <template v-if="!error">
          <p v-if="!records.length" class="description">暂无打赏申请。</p>
          <button v-for="item in records" :key="item.id" class="history-row" type="button" @click="selectRequest(item)">
            <span><strong>{{ item.remarkCode }}</strong><small>{{ date.format(new Date(item.updatedAt)) }}</small></span>
            <span>{{ donationStatusLabel[item.status] }}<small v-if="item.points">+{{ item.points }} 积分</small></span>
          </button>
        </template>
        <div v-if="historyOffset || hasMore || error" class="dialog-actions">
          <button v-if="error" class="quiet-button" type="button" @click="showHistory(historyOffset)">刷新记录</button>
          <button v-if="historyOffset" class="quiet-button" type="button" @click="showHistory(historyOffset - 20)">上一页</button>
          <button v-if="hasMore" class="quiet-button" type="button" @click="showHistory(historyOffset + 20)">下一页</button>
        </div>
      </div>
      <template v-else-if="request">
        <template v-if="editable">
          <div class="donation-progress" aria-label="打赏步骤">
            <span :aria-current="step === 'payment' ? 'step' : undefined">付款</span>
            <span aria-hidden="true">›</span>
            <span :aria-current="step === 'proof' ? 'step' : undefined">上传凭证</span>
          </div>
          <p v-if="request.reviewNote" class="review-note">{{ request.reviewNote }}</p>
          <template v-if="step === 'payment'">
            <section class="payment-step" aria-labelledby="donation-payment">
              <h3 id="donation-payment" ref="paymentTitle" tabindex="-1">选择打赏金额</h3>
              <div class="channel-picker" role="group" aria-label="收款方式">
                <button v-for="item in channels" :key="item.id" class="channel-button" type="button" :aria-pressed="item.id === channelId"
                  @click="selectChannel(item.id)">{{ item.label }}</button>
              </div>
              <div class="payment-layout">
                <div class="amount-options">
                  <div v-if="fixedCodes.length" class="tier-picker" role="group" aria-label="固定金额">
                    <button v-for="option in fixedCodes" :key="option.qrUrl" class="tier-button" type="button"
                      :aria-pressed="choice === option.amountCents" @click="selectAmount(option.amountCents)">
                      <span class="money-symbol">¥</span>{{ formatTier(option.amountCents) }}
                    </button>
                  </div>
                  <label v-if="customCode" class="custom-field" for="donation-custom-amount" :class="{ selected: choice === 'custom' }">
                    <span>自定义金额</span>
                    <input id="donation-custom-amount" v-model="customAmount" type="text" inputmode="decimal" maxlength="20"
                      placeholder="金额（元）" @focus="selectAmount('custom')" @input="selectAmount('custom')">
                  </label>
                  <p v-if="!channel?.codes.length" class="help">当前渠道的收款码待配置。</p>
                </div>
                <div class="qr-area" aria-live="polite">
                  <template v-if="selectedCode && failedQR !== selectedCode.qrUrl">
                    <img :key="selectedCode.qrUrl" :src="selectedCode.qrUrl" :alt="`${channel?.label}收款码`"
                      @error="failedQR = ($event.target as HTMLImageElement).getAttribute('src') || ''">
                    <p>{{ choice === 'custom' ? '扫码后输入打赏金额' : '请扫码付款' }}</p>
                  </template>
                  <p v-else-if="selectedCode">收款码暂不可用，请重新打开打赏查看。</p>
                  <p v-else-if="channel?.codes.length">选择金额后显示收款码</p>
                  <p v-else>暂无收款码</p>
                </div>
              </div>
              <div class="code-box">
                <span>付款备注码</span>
                <code>{{ request.remarkCode }}</code>
                <button class="quiet-button" type="button" @click="copyCode">复制</button>
              </div>
              <p class="help" role="status">{{ copyStatus || '扫码后，把这串码填入支付页面的「备注」。' }}</p>
            </section>
            <div class="dialog-actions">
              <button class="primary-button" type="button" @click="changeStep('proof')">我已付款，上传截图</button>
            </div>
          </template>
          <form v-else class="donation-form" @submit.prevent="submit">
            <section class="receipt-step" aria-labelledby="donation-receipt">
              <h3 id="donation-receipt" ref="proofTitle" tabindex="-1">提交付款凭证</h3>
              <p class="help receipt-code">付款备注码 <code>{{ request.remarkCode }}</code></p>
              <div class="receipt-fields">
                <div>
                  <label for="donation-proof-channel">付款方式</label>
                  <select id="donation-proof-channel" v-model="proofChannel" class="amount-input" :disabled="saving">
                    <option v-for="item in channels" :key="item.id" :value="item.id">{{ item.label }}</option>
                  </select>
                </div>
                <div>
                  <label for="donation-amount">实际支付金额（元）</label>
                  <input id="donation-amount" v-model="proofAmount" class="amount-input" type="text" inputmode="decimal"
                    placeholder="0.00" maxlength="20" required :disabled="saving">
                </div>
              </div>
              <label id="proof-title" for="donation-proof">{{ request.hasProof ? '上传补充截图' : '付款成功截图' }}</label>
              <label class="proof-control" for="donation-proof" :class="{ 'uploading-proof': saving }">
                <span class="file-action" aria-hidden="true">选择截图</span>
                <span class="file-name" aria-live="polite">{{ proof?.name || '未选择文件' }}</span>
                <input id="donation-proof" class="proof-input" type="file" accept="image/png,image/jpeg"
                  aria-labelledby="proof-title" aria-describedby="proof-help" :disabled="saving" @change="chooseProof">
              </label>
              <p id="proof-help" class="help">请保留付款金额、时间和交易单号。支持 PNG、JPG，最大 5 MB。</p>
              <a v-if="request.hasProof" class="proof-link" :href="`/api/donations/${request.id}/proof`" target="_blank" rel="noopener">查看上次提交的截图</a>
            </section>
            <div class="dialog-actions">
              <button class="quiet-button" type="button" :disabled="saving" @click="changeStep('payment')">返回付款</button>
              <button class="primary-button" type="submit" :disabled="!proof || !amountCents || saving">{{ saving ? '正在提交…' : '提交审核' }}</button>
            </div>
          </form>
        </template>
        <div v-else class="result">
          <p v-if="status === 'pending'">凭证已提交。核对到账后，积分会发放到当前账号。</p>
          <p v-else-if="status === 'credited'">已发放 <strong>{{ request.points }}</strong> 积分。</p>
          <p v-if="request.reviewNote">{{ request.reviewNote }}</p>
          <p class="description">付款备注码 <code>{{ request.remarkCode }}</code></p>
          <a v-if="request.hasProof" class="proof-link" :href="`/api/donations/${request.id}/proof`" target="_blank" rel="noopener">查看已提交截图</a>
          <div class="dialog-actions"><button class="quiet-button" type="button" @click="loadDraft">发起新打赏</button></div>
        </div>
      </template>
      <button v-else-if="!loading" class="quiet-button" type="button" @click="loadDraft">重新加载</button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </template>
  </dialog>
</template>

<style scoped>
.donation-dialog { width: min(650px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); margin: auto; padding: 24px; overflow: auto; border: 1px solid var(--border); border-radius: 18px; background: var(--card); color: var(--foreground); box-shadow: 0 24px 78px #0009; color-scheme: dark; }
.donation-dialog::backdrop { background: #080a08bd; }
.login-gate { width: min(400px, calc(100vw - 28px)); }
.dialog-heading, .dialog-nav, .dialog-actions { display: flex; align-items: center; gap: 12px; }
.dialog-heading { justify-content: space-between; }
.dialog-heading h2 { margin: 0; font-size: 21px; font-weight: 700; }
.dialog-nav { justify-content: space-between; min-height: 38px; margin: 12px 0; }
.dialog-nav > button { margin-left: auto; }
.dialog-nav h3, .payment-step h3, .receipt-step h3 { margin: 0; font-size: 15px; font-weight: 650; }
.dialog-actions { justify-content: flex-end; margin-top: 18px; }
.close-button, .quiet-button, .primary-button, .channel-button, .tier-button { min-height: 37px; padding: 7px 12px; border: 1px solid var(--border); border-radius: 9px; background: var(--secondary); color: var(--foreground); font: inherit; font-size: 13px; cursor: pointer; }
.close-button { width: 36px; padding: 0; border-color: transparent; background: transparent; color: var(--muted-foreground); font-size: 24px; }
.close-button:hover, .quiet-button:hover { background: var(--accent); }
.primary-button { border-color: var(--primary); background: var(--primary); color: var(--primary-foreground); font-weight: 650; }
.primary-button:disabled, .quiet-button:disabled, .channel-button:disabled { opacity: .5; cursor: default; }
.description, .help, .error, .review-note { margin: 10px 0; color: var(--muted-foreground); font-size: 13px; line-height: 1.65; }
.help { font-size: 12px; }
.error { color: var(--destructive); }
.review-note { padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px; color: #e7d2a0; }
.status-chip { padding: 4px 8px; border-radius: 6px; background: var(--accent); color: #d0e4bb; font-size: 12px; }
.donation-progress { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; color: var(--muted-foreground); font-size: 13px; }
.donation-progress [aria-current="step"] { color: #d6f9b9; font-weight: 650; }
.payment-step, .receipt-step { min-width: 0; padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: #151814; }
.channel-picker { display: flex; gap: 7px; margin: 11px 0; }
.channel-button { flex: 1; white-space: nowrap; }
.channel-button[aria-pressed="true"], .tier-button[aria-pressed="true"], .custom-field.selected { border-color: #67824f; background: #2c3925; color: #d6f9b9; }
.payment-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .85fr); gap: 12px; align-items: start; margin-bottom: 11px; }
.tier-picker { display: grid; grid-template-columns: repeat(auto-fit, minmax(65px, 1fr)); gap: 7px; }
.tier-button { min-height: 42px; font-size: 15px; font-weight: 650; overflow-wrap: anywhere; }
.money-symbol { margin-right: 3px; font-size: 13px; }
.custom-field { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-height: 43px; margin-top: 9px; padding: 5px 8px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
.custom-field input { flex: 1; width: 100%; min-width: 88px; padding: 5px 6px; border: 0; border-radius: 5px; background: #151814; color: var(--foreground); font: inherit; }
.code-box { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 9px; padding: 7px 9px; border: 1px solid var(--border); border-radius: 8px; font-size: 12px; }
.code-box code { margin-left: auto; color: #d8f8bc; font-size: 14px; letter-spacing: .04em; user-select: all; }
.code-box button { min-height: 29px; padding: 4px 7px; }
.qr-area { display: grid; place-items: center; gap: 6px; min-height: 173px; padding: 10px; border: 1px dashed #4a5444; border-radius: 9px; color: var(--muted-foreground); font-size: 13px; text-align: center; }
.qr-area img { display: block; width: min(100%, 160px); height: auto; border-radius: 6px; background: #fff; }
.qr-area p { margin: 0; }
.receipt-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.receipt-code code { padding-inline: 4px; color: #d8f8bc; }
.receipt-step label { display: block; margin: 12px 0 5px; color: var(--foreground); font-size: 13px; }
.amount-input, .receipt-step .proof-control { width: 100%; min-height: 37px; border: 1px solid var(--input); border-radius: 8px; background: var(--card); color: var(--foreground); font: inherit; font-size: 13px; }
.amount-input { padding: 8px 10px; }
.receipt-step .proof-control { position: relative; display: flex; align-items: center; gap: 8px; margin: 0; padding: 5px; cursor: pointer; }
.proof-control:focus-within { outline: 2px solid var(--ring); outline-offset: 2px; }
.receipt-step .uploading-proof { opacity: .5; cursor: default; }
.file-action { flex: none; padding: 4px 7px; border-radius: 5px; background: var(--secondary); }
.file-name { overflow: hidden; color: var(--muted-foreground); text-overflow: ellipsis; white-space: nowrap; }
.proof-input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.proof-link { color: #c5e7aa; font-size: 13px; }
.history-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; margin-top: 7px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 9px; background: #1f241d; color: var(--foreground); font: inherit; text-align: left; cursor: pointer; }
.history-row small { display: block; margin-top: 4px; color: var(--muted-foreground); }
.history-row > span:last-child { text-align: right; }
.result { padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: #151814; font-size: 14px; }
.result p { overflow-wrap: anywhere; }
.donation-dialog :is(button, input, a):focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
@media (max-width: 590px) { .donation-dialog { padding: 16px; } .payment-layout { grid-template-columns: 1fr; gap: 10px; } }
</style>
