import { describe, expect, it } from 'vitest'
import { approxLength, compactCv, emptyCv, isCvEmpty, keywordCoverage, normalizeCv } from './cvStructured'

const AVATAR = 'data:image/jpeg;base64,' + 'A'.repeat(5000)

describe('avatar and skill levels', () => {
  it('keeps only valid inline image avatars', () => {
    expect(normalizeCv({ personal: { avatar: AVATAR } }).personal.avatar).toBe(AVATAR)
    expect(normalizeCv({ personal: { avatar: 'https://evil.example/x.png' } }).personal.avatar).toBeUndefined()
    expect(normalizeCv({ personal: { avatar: 'data:image/svg+xml;base64,AAAA' } }).personal.avatar).toBeUndefined()
  })

  it('ignores the photo when judging content', () => {
    const cv = { ...emptyCv(), personal: { ...emptyCv().personal, avatar: AVATAR } }
    expect(isCvEmpty(cv)).toBe(true)
    expect(approxLength(cv)).toBe(0)
    expect(keywordCoverage(cv, ['AAAA']).hit).toBe(0)
  })

  it('clamps levels and drops ratings for removed skills', () => {
    const cv = normalizeCv({ skills: { technical: ['Python'], levels: { Python: 9, Go: 3, Rust: 2.6 } } })
    expect(cv.skills.levels).toEqual({ Go: 3, Rust: 3 })
    const compacted = compactCv({ ...cv, skills: { ...cv.skills, levels: { Python: 4, Go: 3 } } })
    expect(compacted.skills.levels).toEqual({ Python: 4 })
  })
})
