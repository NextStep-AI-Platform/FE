import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { CheckCircle2, Star, X } from 'lucide-react'
import { useApp } from '../../contexts/AppContext'
import { TESTIMONIAL_FEATURES, type TestimonialFeature } from '../../data/testimonials'
import {
  MAX_FEEDBACK_LENGTH, dismissFeedback, loadFeedbackState, onFeedbackPrompt, shouldPromptFeedback, submitFeedback,
} from '../../lib/usageFeedback'

const RATING_LABELS = ['Rất tệ', 'Chưa tốt', 'Tạm được', 'Tốt', 'Rất hữu ích']
/** Short delay so the popup appears after the next page has painted. */
const SHOW_DELAY_MS = 400

/** Mounted once inside the router: shows the rating popup after the user leaves an analysis result. */
export default function UsageFeedbackHost() {
  const { user, isAuthenticated } = useApp()
  const [analysisId, setAnalysisId] = useState<string | null>(null)
  const userId = isAuthenticated ? user?.id : null

  useEffect(() => {
    if (!userId) return
    let timer: number | undefined
    const off = onFeedbackPrompt(id => {
      if (!shouldPromptFeedback(loadFeedbackState(userId), id)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setAnalysisId(id), SHOW_DELAY_MS)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [userId])

  if (!userId || !analysisId) return null
  return createPortal(
    <UsageFeedbackDialog key={analysisId} userId={userId} analysisId={analysisId} onClose={() => setAnalysisId(null)} />,
    document.body,
  )
}

function UsageFeedbackDialog({ userId, analysisId, onClose }: { userId: string; analysisId: string; onClose: () => void }) {
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [feature, setFeature] = useState<TestimonialFeature>('Phân tích CV–JD')
  const [content, setContent] = useState('')
  const [showOnAbout, setShowOnAbout] = useState(true)
  const [sent, setSent] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)

  const later = (optOut = false) => {
    if (!sent) dismissFeedback(userId, analysisId, optOut)
    onClose()
  }
  const laterRef = useRef(later)
  laterRef.current = later

  useEffect(() => {
    const restore = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLElement>('button[role="radio"]')?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') laterRef.current() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); restore?.focus?.() }
  }, [])

  const submit = () => {
    if (!rating) return
    submitFeedback(userId, { analysisId, rating, feature, content, showOnAbout })
    setSent(true)
  }

  const shown = hover || rating
  return (
    <div className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3 sm:p-4 animate-fade-in"
      onMouseDown={e => { if (e.target === e.currentTarget) later() }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="usage-feedback-title"
        className="bg-ns-card border border-ns rounded-2xl w-full max-w-md shadow-xl p-5 relative">
        <button type="button" onClick={() => later()} aria-label="Đóng"
          className="absolute right-3 top-3 p-1.5 rounded-lg text-ns-faint hover:bg-ns-raised cursor-pointer"><X size={16} /></button>

        {sent ? (
          <div className="text-center py-4">
            <CheckCircle2 size={36} className="text-green-500 mx-auto mb-3" />
            <h2 id="usage-feedback-title" className="font-heading font-semibold text-ns-primary mb-1">Cảm ơn bạn đã đánh giá!</h2>
            <p className="text-ns-muted text-sm mb-4">
              {showOnAbout && content.trim()
                ? 'Nhận xét của bạn đã được thêm vào mục “Người dùng nói gì” ở trang Giới thiệu (hiện chỉ hiển thị trên thiết bị này).'
                : 'Góp ý của bạn giúp NextStep AI cải thiện tốt hơn.'}
            </p>
            <div className="flex justify-center gap-2">
              {showOnAbout && content.trim() && (
                <Link to="/about#nhan-xet" onClick={onClose} className="btn-primary text-sm">Xem trang Giới thiệu</Link>
              )}
              <button type="button" onClick={onClose} className="border border-ns px-4 py-2 rounded-xl text-sm text-ns-secondary cursor-pointer hover:bg-ns-raised">Đóng</button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="usage-feedback-title" className="font-heading font-semibold text-ns-primary pr-8">Bạn thấy kết quả phân tích thế nào?</h2>
            <p className="text-ns-faint text-xs mt-1 mb-4">Mất chưa tới 30 giây. Bạn có thể bỏ qua bất cứ lúc nào.</p>

            <div className="flex items-center gap-1" role="radiogroup" aria-label="Số sao" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map(n => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} sao – ${RATING_LABELS[n - 1]}`}
                  onClick={() => setRating(n)} onMouseEnter={() => setHover(n)}
                  className="p-1 cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-blue-500">
                  <Star size={28} className={n <= shown ? 'fill-amber-400 text-amber-400' : 'text-ns-faint'} />
                </button>
              ))}
              <span className="ml-2 text-sm text-ns-secondary min-w-[5rem]">{shown ? RATING_LABELS[shown - 1] : ''}</span>
            </div>

            <p className="text-ns-secondary text-xs mt-4 mb-1.5">Tính năng bạn vừa dùng</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tính năng">
              {TESTIMONIAL_FEATURES.map(f => (
                <button key={f} type="button" role="radio" aria-checked={feature === f} onClick={() => setFeature(f)}
                  className={`text-xs px-2.5 py-1 rounded-full border cursor-pointer ${
                    feature === f ? 'bg-blue-600 text-white border-blue-600' : 'border-ns text-ns-muted hover:border-blue-500/40'}`}>
                  {f}
                </button>
              ))}
            </div>

            <label className="block mt-4">
              <span className="text-ns-secondary text-xs block mb-1.5">Nhận xét (không bắt buộc)</span>
              <textarea value={content} onChange={e => setContent(e.target.value.slice(0, MAX_FEEDBACK_LENGTH))} rows={3}
                placeholder="Điều bạn thích hoặc muốn cải thiện…" className="input-field text-sm resize-none" />
              <span className="text-ns-faint text-[11px] block text-right">{content.length}/{MAX_FEEDBACK_LENGTH}</span>
            </label>

            <label className="flex items-start gap-2 text-xs text-ns-secondary mt-1 cursor-pointer">
              <input type="checkbox" checked={showOnAbout} onChange={e => setShowOnAbout(e.target.checked)} className="mt-0.5" />
              <span>Hiển thị nhận xét này (ẩn danh, không kèm tên hay email) ở mục nhận xét trang Giới thiệu</span>
            </label>

            <div className="flex items-center justify-between gap-2 mt-5">
              <button type="button" onClick={() => later(true)} className="text-xs text-ns-faint hover:text-ns-secondary underline cursor-pointer">Không hỏi lại</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => later()} className="border border-ns px-4 py-2 rounded-xl text-sm text-ns-secondary cursor-pointer hover:bg-ns-raised">Để sau</button>
                <button type="button" onClick={submit} disabled={!rating} title={rating ? undefined : 'Chọn số sao trước khi gửi'}
                  className="btn-primary text-sm disabled:opacity-50 disabled:cursor-not-allowed">Gửi đánh giá</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
