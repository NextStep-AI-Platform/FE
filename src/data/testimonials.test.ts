import { describe, expect, it } from 'vitest'
import { TESTIMONIALS, TESTIMONIAL_FEATURES } from './testimonials'

describe('illustrative testimonials', () => {
  it('has complete entries with unique ids', () => {
    expect(TESTIMONIALS.length).toBeGreaterThanOrEqual(3)
    const ids = TESTIMONIALS.map(item => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const item of TESTIMONIALS) {
      expect(item.alias.trim()).not.toBe('')
      expect(item.persona.trim()).not.toBe('')
      expect(item.content.trim().length).toBeGreaterThan(40)
    }
  })

  it('only references known product features', () => {
    for (const item of TESTIMONIALS) {
      expect(TESTIMONIAL_FEATURES).toContain(item.feature)
    }
  })

  it('does not claim to be real user experiences', () => {
    for (const item of TESTIMONIALS) {
      expect(item.content.toLowerCase()).not.toContain('trải nghiệm thật')
      expect(Object.keys(item)).not.toEqual(expect.arrayContaining(['avatar']))
    }
  })
})
