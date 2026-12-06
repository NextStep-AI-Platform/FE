export interface JobEvidence {
  verificationStatus?: 'verified_open' | 'source_listed'
  verifiedAt?: string | null
  linkCheckedAt?: string | null
  observedAt?: string | null
  expiresAt?: string | null
  expiryStatus?: 'provided' | 'unknown'
}

export function evidenceLabel(item: JobEvidence): string {
  if (item.verificationStatus === 'source_listed') return 'Tin từ nguồn tuyển dụng — chưa xác minh còn tuyển'
  if (item.verificationStatus === 'verified_open' || item.verifiedAt) return 'Đã xác minh còn tuyển'
  return 'Tin từ nguồn tuyển dụng'
}

export function expiryLabel(item: JobEvidence): string {
  return item.expiresAt
    ? `Hết hạn: ${new Date(item.expiresAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
    : 'Nguồn chưa cung cấp hạn tuyển'
}

export function evidenceDates(item: JobEvidence): string {
  const date = (value: string) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  return [item.observedAt ? `Ghi nhận: ${date(item.observedAt)}` : '',
    item.linkCheckedAt ? `Kiểm tra liên kết: ${date(item.linkCheckedAt)}` : '',
    item.verificationStatus !== 'source_listed' && item.verifiedAt ? `Xác minh: ${date(item.verifiedAt)}` : '',
  ].filter(Boolean).join(' · ')
}
