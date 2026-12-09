<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { formatDate, number } from './api'
import { channelLabel, donationStatusLabel, formatAmount, listDonations } from './donations'
import type { DonationRequest } from './donations'
import DonationReviewDialog from './DonationReviewDialog.vue'

const pageSize = 20
const requests = shallowRef<DonationRequest[]>([])
const selected = shallowRef<DonationRequest | null>(null)
const status = shallowRef('pending')
const search = shallowRef('')
const appliedSearch = shallowRef('')
const offset = shallowRef(0)
const hasMore = shallowRef(false)
const loading = shallowRef(false)
const error = shallowRef('')
const notice = shallowRef('')
let revision = 0

async function load() {
  const current = ++revision
  loading.value = true
  error.value = ''
  try {
    const result = await listDonations(status.value, appliedSearch.value, offset.value)
    if (current !== revision) return
    requests.value = result.requests
    hasMore.value = result.hasMore
  } catch (cause) {
    if (current === revision) error.value = cause instanceof Error ? cause.message : '打赏申请读取失败。'
  } finally {
    if (current === revision) loading.value = false
  }
}

function applyFilters() {
  appliedSearch.value = search.value.trim()
  offset.value = 0
  void load()
}

function changePage(delta: number) {
  offset.value += delta * pageSize
  void load()
}

function reviewed(request: DonationRequest) {
  notice.value = request.status === 'credited' && request.points
    ? `已向 ${request.email} 发放 ${number(request.points)} 积分。`
    : `${request.remarkCode} 已更新为「${donationStatusLabel[request.status]}」。`
  selected.value = null
  void load()
}

function closeDetail() {
  selected.value = null
  void load()
}

onMounted(load)
onBeforeUnmount(() => { revision++ })
</script>

<template>
  <main class="users-page">
    <div class="page-heading">
      <div><h1>打赏审核</h1><p class="muted">按备注码查找申请，核对到账后为对应用户发放积分。</p></div>
    </div>
    <p v-if="notice" class="notice success" role="status">{{ notice }}</p>
    <section class="user-card" aria-label="打赏申请列表">
      <div class="table-toolbar">
        <div class="table-title">打赏申请</div>
        <form class="search-form donation-filters" @submit.prevent="applyFilters">
          <label class="sr-only" for="donation-status">申请状态</label>
          <select id="donation-status" v-model="status" @change="applyFilters">
            <option value="">全部状态</option>
            <option v-for="(label, key) in donationStatusLabel" :key="key" :value="key">{{ label }}</option>
          </select>
          <label class="sr-only" for="donation-search">搜索备注码、邮箱或用户 ID</label>
          <input id="donation-search" v-model="search" placeholder="备注码、邮箱或用户 ID" maxlength="254">
          <button class="secondary" type="submit" :disabled="loading">搜索</button>
          <button class="icon-button" type="button" aria-label="刷新打赏列表" :disabled="loading" @click="load">↻</button>
        </form>
      </div>
      <div v-if="error" class="empty-state" role="alert"><strong>{{ error }}</strong><button class="secondary" @click="load">重试</button></div>
      <div v-else-if="loading" class="empty-state" role="status">正在读取打赏申请…</div>
      <div v-else-if="!requests.length" class="empty-state"><strong>暂无符合条件的打赏申请</strong></div>
      <div v-else class="table-scroll">
        <table>
          <thead><tr><th>备注码</th><th>关联用户</th><th>付款渠道</th><th>用户申报金额</th><th>更新时间</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="request in requests" :key="request.id">
              <td><strong class="remark">{{ request.remarkCode }}</strong></td>
              <td><strong>{{ request.email }}</strong><span class="user-id">{{ request.userId }}</span></td>
              <td>{{ request.channel ? channelLabel[request.channel] : '—' }}</td>
              <td>{{ request.reportedCents ? formatAmount(request.reportedCents) : '—' }}</td>
              <td class="date-cell">{{ formatDate(request.updatedAt) }}</td>
              <td><span class="state-badge" :class="{ active: request.status === 'credited' }">{{ donationStatusLabel[request.status] }}</span></td>
              <td><button type="button" class="text-button" @click="selected = request">{{ request.status === 'pending' ? '查看并审核' : '查看详情' }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer v-if="offset || hasMore" class="table-footer">
        <nav aria-label="打赏申请分页">
          <button class="secondary" :disabled="loading || !offset" @click="changePage(-1)">上一页</button>
          <span>第 {{ offset / pageSize + 1 }} 页</span>
          <button class="secondary" :disabled="loading || !hasMore" @click="changePage(1)">下一页</button>
        </nav>
      </footer>
    </section>
    <DonationReviewDialog v-if="selected" :key="selected.id" :request="selected" @close="closeDetail" @reviewed="reviewed" />
  </main>
</template>

<style scoped>
.donation-filters { flex-wrap: wrap; }
.donation-filters select { max-width: 100%; min-height: 37px; border: 1px solid #d1d7ce; border-radius: 8px; padding: 7px 9px; background: #fff; color: #252a22; font: inherit; }
.remark { font-family: ui-monospace, monospace; letter-spacing: .035em; }
</style>
