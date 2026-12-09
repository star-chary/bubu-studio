<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import { auth, formatDate } from './api'
import { channelLabel, donationStatusLabel, formatAmount, reviewDonation } from './donations'
import type { DonationRequest, ReviewStatus } from './donations'

const { request } = defineProps<{ request: DonationRequest }>()
const emit = defineEmits<{ close: []; reviewed: [request: DonationRequest] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const decision = shallowRef<ReviewStatus>('credited')
const canGrant = computed(() => decision.value === 'credited')
const verifiedAmount = shallowRef(request.reportedCents ? (request.reportedCents / 100).toFixed(2) : '')
const transaction = shallowRef('')
const points = shallowRef<number | ''>('')
const note = shallowRef('')
const busy = shallowRef(false)
const error = shallowRef('')
const proofURL = computed(() => `/api/admin/donations/${request.id}/proof?v=${request.revision}`)

async function submit() {
  if (busy.value || request.status !== 'pending') return
  const cents = Math.round(Number(verifiedAmount.value) * 100)
  const count = Number(points.value)
  if (canGrant.value && (!Number.isSafeInteger(cents) || cents <= 0 || !Number.isInteger(count) || count < 1 || count > auth.maxGrantPoints || !transaction.value.trim())) {
    error.value = '请填写核实金额、收款交易单号和发放积分。'
    return
  }
  if (!canGrant.value && !note.value.trim()) {
    error.value = '请填写用户可以看到的处理原因。'
    return
  }
  busy.value = true
  error.value = ''
  try {
    const result = await reviewDonation(request.id, {
      revision: request.revision, status: decision.value, note: note.value.trim(),
      ...(canGrant.value ? { verifiedCents: cents, paymentReference: transaction.value.trim(), points: count } : {}),
    })
    emit('reviewed', result)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '审核结果暂时无法确认，请重新打开申请查看。'
  } finally { busy.value = false }
}

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="review-dialog" aria-labelledby="donation-review-title" @close="emit('close')" @cancel="busy && $event.preventDefault()">
    <header class="review-head">
      <div><h2 id="donation-review-title">打赏 {{ request.remarkCode }}</h2><p class="muted">{{ donationStatusLabel[request.status] }}</p></div>
      <button class="icon-button" type="button" aria-label="关闭打赏详情" :disabled="busy" @click="dialog?.close()">×</button>
    </header>
    <div class="review-main" :class="{ 'with-form': request.status === 'pending' }">
      <section class="review-proof" aria-label="申请和付款凭证">
        <dl class="review-info">
          <div class="review-account"><dt>关联账号</dt><dd>{{ request.email }}</dd><dd class="user-id">{{ request.userId }}</dd></div>
          <div><dt>收款方式</dt><dd>{{ request.channel ? channelLabel[request.channel] : '—' }}</dd></div>
          <div><dt>用户申报金额</dt><dd>{{ request.reportedCents ? formatAmount(request.reportedCents) : '—' }}</dd></div>
          <div v-if="request.submittedAt"><dt>提交时间</dt><dd>{{ formatDate(request.submittedAt) }}</dd></div>
          <div v-if="request.verifiedCents"><dt>核实金额</dt><dd>{{ formatAmount(request.verifiedCents) }}</dd></div>
          <div v-if="request.paymentReference"><dt>收款交易单号</dt><dd>{{ request.paymentReference }}</dd></div>
          <div v-if="request.points"><dt>发放积分</dt><dd>{{ request.points }}</dd></div>
        </dl>
        <p v-if="request.reviewNote" class="notice">{{ request.reviewNote }}</p>
        <a v-if="request.hasProof" class="receipt-preview" :href="proofURL" target="_blank" rel="noopener">
          <img :src="proofURL" alt="用户上传的付款凭证">
          <span>打开凭证原图 ↗</span>
        </a>
      </section>
      <form v-if="request.status === 'pending'" class="review-form" @submit.prevent="submit">
        <p class="muted">请在收款方账单核实到账、金额与交易单号。</p>
        <label for="review-decision">处理方式</label>
        <select id="review-decision" v-model="decision" :disabled="busy">
          <option value="credited">确认到账并发放积分</option><option value="needs_info">请用户补充</option><option value="rejected">未通过</option>
        </select>
        <template v-if="canGrant">
          <label for="verified-amount">核实金额（元）</label>
          <input id="verified-amount" v-model="verifiedAmount" type="number" min="0.01" step="0.01" inputmode="decimal" required :disabled="busy">
          <label for="payment-reference">收款账单交易单号</label>
          <input id="payment-reference" v-model="transaction" maxlength="128" required :disabled="busy">
          <label for="donation-points">发放积分</label>
          <input id="donation-points" v-model="points" type="number" min="1" :max="auth.maxGrantPoints" step="1" inputmode="numeric" required :disabled="busy">
        </template>
        <label for="review-note">{{ canGrant ? '给用户的说明（选填）' : '给用户的说明' }}</label>
        <textarea id="review-note" v-model="note" :maxlength="auth.maxReasonLength" :required="!canGrant" rows="2" :disabled="busy"></textarea>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
        <div class="review-actions">
          <button type="button" class="secondary" :disabled="busy" @click="dialog?.close()">取消</button>
          <button type="submit" class="primary" :disabled="busy">{{ busy ? '正在处理…' : canGrant ? '确认并发放' : '保存审核结果' }}</button>
        </div>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.review-dialog { width: min(550px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); margin: auto; padding: 0; overflow: auto; border: 1px solid #d9ded4; border-radius: 17px; background: #fbfcfa; color: #222a1e; box-shadow: 0 24px 70px #10200f48; }
.review-dialog::backdrop { background: #10160f84; }
.review-head { position: sticky; z-index: 1; top: 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 19px 22px; border-bottom: 1px solid #e3e7df; background: #fbfcfa; }
.review-head h2, .review-head p { margin: 0; }
.review-head p { margin-top: 4px; font-size: 13px; }
.review-main { padding: 18px 22px 22px; }
.review-proof { min-width: 0; }
.review-info { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px 15px; margin: 0 0 16px; }
.review-account { grid-column: 1 / -1; }
.review-info dt { margin-bottom: 4px; color: #626e5f; font-size: 12px; }
.review-info dd { margin: 0; overflow-wrap: anywhere; }
.receipt-preview { display: grid; place-items: center; gap: 8px; padding: 10px; border: 1px solid #dce2d7; border-radius: 10px; background: #eff2ec; color: #365333; font-size: 13px; }
.receipt-preview img { max-width: 100%; max-height: 300px; object-fit: contain; }
.review-form { display: grid; gap: 7px; margin-top: 16px; }
.review-form label { margin-top: 3px; }
.review-form select, .review-form textarea { width: 100%; border: 1px solid #cfd7cb; border-radius: 8px; padding: 9px 11px; background: #fff; color: #222a1e; font: inherit; }
.review-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 9px; }
@media (min-width: 750px) {
  .review-dialog:has(.with-form) { width: min(825px, calc(100vw - 28px)); }
  .with-form { display: grid; grid-template-columns: 1fr 1fr; align-items: start; gap: 25px; }
  .with-form .review-form { margin-top: 0; }
  .review-form > .muted { margin-top: 0; }
}
</style>
