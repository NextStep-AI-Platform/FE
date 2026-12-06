/**
 * Đánh giá sau khi dùng sản phẩm. Chưa có API/DB: lưu trên trình duyệt theo từng tài khoản,
 * nên đánh giá chỉ hiện lại cho chính người viết, trên thiết bị này (trang About).
 */
import type { Testimonial, TestimonialFeature } from '../data/testimonials'

export interface UsageFeedback {
  id: string
  analysisId: string
  rating: number
  feature: TestimonialFeature
  content: string
  /** Người dùng đồng ý hiện (ẩn danh) trong mục nhận xét ở trang About. */
  showOnAbout: boolean
  createdAt: string
}

export interface UsageFeedbackState {
  entries: UsageFeedback[]
  /** Phân tích đã hỏi rồi (đã gửi hoặc bấm "Để sau"): không hỏi lại cho cùng phân tích. */
  askedAnalysisIds: string[]
  optedOut: boolean
}

type KV = Pick<Storage, 'getItem' | 'setItem'>

export const MAX_FEEDBACK_LENGTH = 500
const MAX_ENTRIES = 50
const MAX_ASKED = 200
/** Người dùng phải ở lại trang kết quả ít nhất chừng này mới tính là "đã xem xong". */
export const MIN_VIEW_MS = 8000

const keyFor = (userId: string) => `ns-usage-feedback:${userId}`
const emptyState = (): UsageFeedbackState => ({ entries: [], askedAnalysisIds: [], optedOut: false })

export function loadFeedbackState(userId: string | null | undefined, store: KV | null = safeStorage()): UsageFeedbackState {
  if (!userId || !store) return emptyState()
  try {
    const raw = JSON.parse(store.getItem(keyFor(userId)) || 'null')
    if (!raw || typeof raw !== 'object') return emptyState()
    return {
      entries: Array.isArray(raw.entries) ? raw.entries.filter(isEntry) : [],
      askedAnalysisIds: Array.isArray(raw.askedAnalysisIds) ? raw.askedAnalysisIds.filter((x: unknown) => typeof x === 'string') : [],
      optedOut: raw.optedOut === true,
    }
  } catch {
    return emptyState()
  }
}

function saveFeedbackState(userId: string, state: UsageFeedbackState, store: KV | null = safeStorage()) {
  try { store?.setItem(keyFor(userId), JSON.stringify(state)) } catch { /* storage full/unavailable */ }
}

export const shouldPromptFeedback = (state: UsageFeedbackState, analysisId: string) =>
  !state.optedOut && !state.askedAnalysisIds.includes(analysisId)

const markAsked = (state: UsageFeedbackState, analysisId: string): UsageFeedbackState => ({
  ...state,
  askedAnalysisIds: [...state.askedAnalysisIds.filter(id => id !== analysisId), analysisId].slice(-MAX_ASKED),
})

export function submitFeedback(
  userId: string,
  input: Omit<UsageFeedback, 'id' | 'createdAt' | 'content'> & { content: string },
  store: KV | null = safeStorage(),
  now = new Date(),
): UsageFeedback {
  const entry: UsageFeedback = {
    ...input,
    rating: Math.min(5, Math.max(1, Math.round(input.rating))),
    content: input.content.trim().slice(0, MAX_FEEDBACK_LENGTH),
    id: `fb-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now.toISOString(),
  }
  const state = markAsked(loadFeedbackState(userId, store), input.analysisId)
  saveFeedbackState(userId, { ...state, entries: [entry, ...state.entries].slice(0, MAX_ENTRIES) }, store)
  return entry
}

export function dismissFeedback(userId: string, analysisId: string, optOut = false, store: KV | null = safeStorage()) {
  const state = markAsked(loadFeedbackState(userId, store), analysisId)
  saveFeedbackState(userId, { ...state, optedOut: state.optedOut || optOut }, store)
}

/** Đánh giá của chính người dùng (đã cho phép hiện) dưới dạng thẻ nhận xét cho About. */
export function ownTestimonials(state: UsageFeedbackState): Testimonial[] {
  return state.entries
    .filter(e => e.showOnAbout && e.content.length > 0)
    .map(e => ({
      id: e.id,
      alias: 'Bạn',
      persona: 'Đánh giá của bạn',
      feature: e.feature,
      content: e.content,
      rating: e.rating,
      source: 'own' as const,
    }))
}

function isEntry(v: unknown): v is UsageFeedback {
  const e = v as UsageFeedback
  return !!e && typeof e.id === 'string' && typeof e.analysisId === 'string' && typeof e.rating === 'number'
    && typeof e.feature === 'string' && typeof e.content === 'string' && typeof e.createdAt === 'string'
}

function safeStorage(): KV | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

// ── Prompt request bus ───────────────────────────────────────────────────────
// The results page raises a request when the user leaves; the popup host (mounted once
// at app level, so it survives route changes) listens and decides whether to show.
type Listener = (analysisId: string) => void
const listeners = new Set<Listener>()

export function onFeedbackPrompt(listener: Listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function requestFeedbackPrompt(analysisId: string) {
  listeners.forEach(l => l(analysisId))
}
