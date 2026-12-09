import { persistenceRequest, writeJSON } from './persistence'

export type DonationChannelId = 'wechat' | 'alipay'
export type DonationStatus = 'draft' | 'pending' | 'needs_info' | 'credited' | 'rejected'

export interface DonationRequest {
  id: string
  remarkCode: string
  status: DonationStatus
  revision: number
  channel?: DonationChannelId
  reportedCents?: number
  hasProof: boolean
  points?: number
  reviewNote?: string
  updatedAt: string
}

export interface DonationChannel {
  id: DonationChannelId
  label: string
  codes: DonationPaymentOption[]
}

export interface DonationPaymentOption {
  amountCents: number | null
  qrUrl: string
}

export const donationStatusLabel: Record<DonationStatus, string> = {
  draft: '待提交凭证',
  pending: '待核对',
  needs_info: '需补充',
  credited: '已发放',
  rejected: '未通过',
}

export function openDonation() {
  return writeJSON<{ request: DonationRequest; channels: DonationChannel[]; maxProofBytes: number }>('/api/donations/draft', {})
}

export function listDonations(offset: number) {
  return persistenceRequest<{ requests: DonationRequest[]; hasMore: boolean }>(`/api/donations?offset=${offset}`)
}

export function submitDonation(request: DonationRequest, channel: DonationChannelId, cents: number, proof: File) {
  const body = new FormData()
  body.set('revision', String(request.revision))
  body.set('channel', channel)
  body.set('cents', String(cents))
  body.set('proof', proof)
  return persistenceRequest<DonationRequest>(`/api/donations/${request.id}/submit`, {
    method: 'POST', body, signal: AbortSignal.timeout(60_000),
  })
}
