import { api } from './api'

export type DonationStatus = 'draft' | 'pending' | 'needs_info' | 'credited' | 'rejected'
export type ReviewStatus = 'credited' | 'needs_info' | 'rejected'

export interface DonationRequest {
  id: string
  userId: string
  email: string
  remarkCode: string
  status: DonationStatus
  revision: number
  channel?: 'wechat' | 'alipay'
  reportedCents?: number
  hasProof: boolean
  verifiedCents?: number
  paymentReference?: string
  points?: number
  reviewNote?: string
  updatedAt: string
  submittedAt?: string
}

export const donationStatusLabel: Record<DonationStatus, string> = {
  draft: '待提交凭证',
  pending: '待核对',
  needs_info: '需补充',
  credited: '已发放',
  rejected: '未通过',
}
export const channelLabel = { wechat: '微信支付', alipay: '支付宝' }
export const formatAmount = (cents: number) => `¥${(cents / 100).toFixed(2)}`

export interface DonationPaymentCode {
  id: string
  channel: keyof typeof channelLabel
  amountCents: number | null
  enabled: boolean
  updatedAt: string
}

const paymentCodesPath = '/api/admin/donation-payment-codes'

export function listPaymentCodes() {
  return api<{ codes: DonationPaymentCode[]; maxImageBytes: number }>(paymentCodesPath)
}

export function addPaymentCode(channel: DonationPaymentCode['channel'], amountCents: number | null, image: File) {
  const body = new FormData()
  body.set('channel', channel)
  if (amountCents !== null) body.set('amountCents', String(amountCents))
  body.set('qr', image)
  return api<DonationPaymentCode>(paymentCodesPath, { method: 'POST', body }, 60_000)
}

export function paymentCodeImageURL(code: DonationPaymentCode) {
  return `${paymentCodesPath}/${code.id}/qr?v=${encodeURIComponent(code.updatedAt)}`
}

export function replacePaymentCode(code: DonationPaymentCode, image: File) {
  return api<DonationPaymentCode>(paymentCodeImageURL(code), { method: 'PUT', body: image }, 60_000)
}

export function setPaymentCodeEnabled(code: DonationPaymentCode, enabled: boolean) {
  return api<DonationPaymentCode>(`${paymentCodesPath}/${code.id}`, {
    method: 'PATCH', body: JSON.stringify({ enabled }),
  })
}

export function listDonations(status: string, query: string, offset: number) {
  const params = new URLSearchParams({ status, q: query, offset: String(offset) })
  return api<{ requests: DonationRequest[]; hasMore: boolean }>(`/api/admin/donations?${params}`)
}

export function reviewDonation(id: string, review: {
  revision: number
  status: ReviewStatus
  verifiedCents?: number
  paymentReference?: string
  points?: number
  note: string
}) {
  return api<DonationRequest>(`/api/admin/donations/${id}/review`, { method: 'POST', body: JSON.stringify(review) })
}
