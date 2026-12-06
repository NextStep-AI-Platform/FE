import { describe, expect, it } from 'vitest'
import {
  MAX_FEEDBACK_LENGTH, dismissFeedback, loadFeedbackState, onFeedbackPrompt, ownTestimonials,
  requestFeedbackPrompt, shouldPromptFeedback, submitFeedback,
} from './usageFeedback'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, data }
}

describe('usage feedback store', () => {
  it('asks once per analysis, after submit or "later"', () => {
    const store = memory()
    expect(shouldPromptFeedback(loadFeedbackState('u1', store), 'a1')).toBe(true)
    dismissFeedback('u1', 'a1', false, store)
    expect(shouldPromptFeedback(loadFeedbackState('u1', store), 'a1')).toBe(false)
    expect(shouldPromptFeedback(loadFeedbackState('u1', store), 'a2')).toBe(true)
    submitFeedback('u1', { analysisId: 'a2', rating: 5, feature: 'Phân tích CV–JD', content: 'Hay', showOnAbout: true }, store)
    expect(shouldPromptFeedback(loadFeedbackState('u1', store), 'a2')).toBe(false)
  })

  it('"Không hỏi lại" stops all prompts for that account only', () => {
    const store = memory()
    dismissFeedback('u1', 'a1', true, store)
    expect(shouldPromptFeedback(loadFeedbackState('u1', store), 'a9')).toBe(false)
    expect(shouldPromptFeedback(loadFeedbackState('u2', store), 'a9')).toBe(true)
  })

  it('clamps rating, trims and caps content', () => {
    const store = memory()
    const e = submitFeedback('u1', { analysisId: 'a1', rating: 9, feature: 'Gợi ý việc làm', content: `  ${'x'.repeat(900)}  `, showOnAbout: false }, store)
    expect(e.rating).toBe(5)
    expect(e.content).toHaveLength(MAX_FEEDBACK_LENGTH)
    expect(loadFeedbackState('u1', store).entries[0].id).toBe(e.id)
  })

  it('shows only consented, non-empty reviews on About, marked as own', () => {
    const store = memory()
    submitFeedback('u1', { analysisId: 'a1', rating: 4, feature: 'Phân tích CV–JD', content: 'Rõ ràng', showOnAbout: true }, store)
    submitFeedback('u1', { analysisId: 'a2', rating: 2, feature: 'Phân tích CV–JD', content: 'Riêng tư', showOnAbout: false }, store)
    submitFeedback('u1', { analysisId: 'a3', rating: 5, feature: 'Phân tích CV–JD', content: '   ', showOnAbout: true }, store)
    const cards = ownTestimonials(loadFeedbackState('u1', store))
    expect(cards.map(c => c.content)).toEqual(['Rõ ràng'])
    expect(cards[0]).toMatchObject({ source: 'own', rating: 4, alias: 'Bạn' })
  })

  it('survives corrupt storage and missing user', () => {
    const store = memory()
    store.setItem('ns-usage-feedback:u1', '{not json')
    expect(loadFeedbackState('u1', store).entries).toEqual([])
    expect(loadFeedbackState(null, store).entries).toEqual([])
  })

  it('delivers prompt requests to listeners until unsubscribed', () => {
    const got: string[] = []
    const off = onFeedbackPrompt(id => got.push(id))
    requestFeedbackPrompt('a1')
    off()
    requestFeedbackPrompt('a2')
    expect(got).toEqual(['a1'])
  })
})
