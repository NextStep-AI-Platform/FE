import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Quote, Star } from 'lucide-react'
import { TESTIMONIALS, type Testimonial } from '../data/testimonials'
import { useApp } from '../contexts/AppContext'
import { loadFeedbackState, ownTestimonials } from '../lib/usageFeedback'
import { getInitials } from '../lib/utils'

const AUTO_MS = 5000
const GAP_PX = 16
const CARD_MIN_H = 320

function useVisibleCount() {
  const [visible, setVisible] = useState(3)

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const sync = () => setVisible(mq.matches ? 3 : 1)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  return visible
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  return reduced
}

function FeedbackCard({ item, widthPx }: { item: Testimonial; widthPx: number }) {
  const own = item.source === 'own'
  return (
    <article
      className={`feedback-card shrink-0 bg-ns-card border rounded-2xl p-5 shadow-card flex flex-col gap-3 ${own ? 'border-blue-500/40' : 'border-ns'}`}
      style={{ width: widthPx, minHeight: CARD_MIN_H, height: CARD_MIN_H }}
    >
      <div className="flex items-start gap-3 shrink-0">
        <span
          className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-sm font-bold shrink-0"
          aria-hidden
        >
          {getInitials(item.alias.replace(/\./g, ''))}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-ns-primary font-semibold text-sm leading-snug">{item.persona}</p>
          {own && item.rating ? (
            <span className="flex gap-0.5 mt-1" role="img" aria-label={`${item.rating}/5 sao`}>
              {[1, 2, 3, 4, 5].map(n => <Star key={n} size={12} className={n <= item.rating! ? 'fill-amber-400 text-amber-400' : 'text-ns-faint'} />)}
            </span>
          ) : null}
          <span className="keep-accent inline-block mt-1.5 rounded-full bg-blue-500/10 border border-blue-500/20 px-2.5 py-0.5 text-[11px] font-medium text-blue-400">
            {item.feature}
          </span>
        </div>
        <Quote size={18} className="keep-accent text-blue-400/50 shrink-0" aria-hidden />
      </div>
      <p className="text-ns-secondary text-sm leading-relaxed flex-1 overflow-y-auto pr-0.5">{item.content}</p>
      <div className="flex items-center justify-between pt-3 border-t border-ns-sub gap-2 shrink-0">
        <span className="text-ns-faint text-[11px]">{item.alias}</span>
        <span className="text-ns-faint text-[11px] uppercase tracking-wide">{own ? 'Chỉ bạn thấy' : 'Minh họa'}</span>
      </div>
    </article>
  )
}

interface FeedbackCarouselProps {
  eyebrow?: string
  title?: string
  subtitle?: string
  className?: string
  id?: string
  /** About: đặt đánh giá người dùng đã gửi (lưu trên thiết bị này) lên đầu danh sách. */
  includeOwnReviews?: boolean
}

export default function FeedbackCarousel({
  eyebrow = 'Phản hồi sau khi sử dụng',
  title = 'Họ nói gì sau khi dùng NextStep AI?',
  subtitle = 'Nhận xét minh họa dựa trên các tính năng hiện có của NextStep AI',
  className = 'py-16 md:py-20',
  id,
  includeOwnReviews = false,
}: FeedbackCarouselProps) {
  const { user, isAuthenticated } = useApp()
  const userId = includeOwnReviews && isAuthenticated ? user?.id : null
  const items = useMemo(
    () => [...(userId ? ownTestimonials(loadFeedbackState(userId)) : []), ...TESTIMONIALS],
    [userId],
  )
  const viewportRef = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const [cardWidth, setCardWidth] = useState(0)
  const [paused, setPaused] = useState(false)
  const dragRef = useRef({ active: false, startX: 0, startIndex: 0, moved: false })
  const visibleCount = useVisibleCount()
  const reducedMotion = usePrefersReducedMotion()

  const maxIndex = Math.max(0, items.length - visibleCount)
  const slideStep = cardWidth + GAP_PX

  const measure = useCallback(() => {
    const vp = viewportRef.current
    if (!vp) return
    const w = vp.clientWidth
    const cw = (w - GAP_PX * (visibleCount - 1)) / visibleCount
    setCardWidth(Math.floor(cw))
  }, [visibleCount])

  useEffect(() => {
    measure()
    const vp = viewportRef.current
    if (!vp) return
    const ro = new ResizeObserver(measure)
    ro.observe(vp)
    return () => ro.disconnect()
  }, [measure])

  useEffect(() => {
    setIndex(prev => Math.min(prev, maxIndex))
  }, [maxIndex])

  const goTo = useCallback(
    (next: number) => {
      setIndex(((next % (maxIndex + 1)) + (maxIndex + 1)) % (maxIndex + 1))
    },
    [maxIndex],
  )

  useEffect(() => {
    if (paused || reducedMotion || maxIndex === 0) return
    const timer = window.setInterval(() => {
      setIndex(prev => (prev >= maxIndex ? 0 : prev + 1))
    }, AUTO_MS)
    return () => window.clearInterval(timer)
  }, [paused, reducedMotion, maxIndex])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, startX: e.clientX, startIndex: index, moved: false }
    setPaused(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || slideStep <= 0) return
    const delta = e.clientX - dragRef.current.startX
    if (Math.abs(delta) > 8) dragRef.current.moved = true
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return
    const delta = e.clientX - dragRef.current.startX
    dragRef.current.active = false
    if (dragRef.current.moved && slideStep > 0) {
      const steps = Math.round(-delta / slideStep)
      if (steps !== 0) goTo(index + steps)
      else if (delta < -40) goTo(index + 1)
      else if (delta > 40) goTo(index - 1)
    }
    window.setTimeout(() => setPaused(false), AUTO_MS)
  }

  const handlePrev = () => {
    setPaused(true)
    goTo(index - 1)
    window.setTimeout(() => setPaused(false), AUTO_MS)
  }

  const handleNext = () => {
    setPaused(true)
    goTo(index + 1)
    window.setTimeout(() => setPaused(false), AUTO_MS)
  }

  return (
    <section id={id} className={`${className} scroll-mt-20`} aria-label={title}>
      <div className="max-w-6xl mx-auto px-6">
        <div className="text-center mb-10 animate-slide-up">
          <p className="text-blue-400 keep-accent text-sm font-semibold uppercase tracking-wider mb-2">
            {eyebrow}
          </p>
          <h2 className="font-heading text-2xl md:text-3xl font-bold text-ns-primary mb-3">
            {title}
          </h2>
          <p className="text-ns-muted text-sm md:text-[15px] max-w-3xl mx-auto px-2">
            {subtitle}
          </p>
        </div>

        <div
          className="flex items-center gap-2 md:gap-4"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <button
            type="button"
            onClick={handlePrev}
            disabled={maxIndex === 0}
            className="hidden md:flex w-10 h-10 shrink-0 rounded-full bg-ns-card border border-ns shadow-card items-center justify-center text-ns-muted hover:text-ns-primary hover:border-blue-500/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Trước"
          >
            <ChevronLeft size={20} />
          </button>

          <div ref={viewportRef} className="flex-1 overflow-hidden min-w-0">
            <div
              className="flex feedback-track"
              style={{
                gap: GAP_PX,
                transform: slideStep > 0 ? `translate3d(-${index * slideStep}px, 0, 0)` : undefined,
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {items.map(item => (
                <FeedbackCard key={item.id} item={item} widthPx={cardWidth || 280} />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleNext}
            disabled={maxIndex === 0}
            className="hidden md:flex w-10 h-10 shrink-0 rounded-full bg-ns-card border border-ns shadow-card items-center justify-center text-ns-muted hover:text-ns-primary hover:border-blue-500/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Sau"
          >
            <ChevronRight size={20} />
          </button>
        </div>

        <div className="flex justify-center items-center gap-3 mt-6">
          <button
            type="button"
            onClick={handlePrev}
            className="md:hidden w-9 h-9 rounded-full bg-ns-card border border-ns flex items-center justify-center cursor-pointer"
            aria-label="Trước"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="flex gap-2">
            {Array.from({ length: maxIndex + 1 }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goTo(i)}
                className={`h-2 rounded-full transition-all duration-300 ${
                  index === i ? 'keep-accent bg-blue-500 w-6' : 'bg-ns-raised w-2 hover:bg-ns-muted'
                }`}
                aria-label={`Slide ${i + 1}`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={handleNext}
            className="md:hidden w-9 h-9 rounded-full bg-ns-card border border-ns flex items-center justify-center cursor-pointer"
            aria-label="Sau"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </section>
  )
}
