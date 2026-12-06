import { describe, expect, it } from 'vitest'
import { evidenceLabel, expiryLabel } from './jobEvidence'

describe('source evidence labels', () => {
  it('never elevates a source-listed posting because a timestamp exists', () => {
    expect(evidenceLabel({ verificationStatus: 'source_listed', verifiedAt: '2026-12-06' })).toContain('chưa xác minh')
  })
  it('supports independently verified and legacy verified cards', () => {
    expect(evidenceLabel({ verificationStatus: 'verified_open' })).toBe('Đã xác minh còn tuyển')
    expect(evidenceLabel({ verifiedAt: '2026-12-06' })).toBe('Đã xác minh còn tuyển')
    expect(evidenceLabel({})).toBe('Tin từ nguồn tuyển dụng')
  })
  it('does not fabricate an expiry', () => {
    expect(expiryLabel({ expiresAt: null })).toBe('Nguồn chưa cung cấp hạn tuyển')
    expect(expiryLabel({ expiresAt: '2026-12-20T00:00:00Z' })).toContain('20/12/2026')
  })
})
