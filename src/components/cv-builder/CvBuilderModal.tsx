import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FilePlus2, Redo2, Undo2, X } from 'lucide-react'
import TemplateGallery from './TemplateGallery'
import CvForm from './CvForm'
import CvRenderer from './CvRenderer'
import CvDownloadMenu from './CvDownloadMenu'
import { approxLength, compactCv, emptyCv, filledSections, isCvEmpty } from '../../lib/cvStructured'
import { clearCvBuilderDraft, loadCvBuilderDraft, saveCvBuilderDraft } from '../../lib/cvBuilderDraft'
import { useCvHistory, useUndoShortcuts } from '../../hooks/useCvHistory'
import { DEFAULT_TEMPLATE_ID } from '../../data/cvTemplates'
import type { CvStructured } from '../../types/cvStructured'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Popup: pick a template, then fill an optional form with live preview. */
export default function CvBuilderModal({ open, initial, initialTemplateId, onClose, onUse }: {
  open: boolean
  initial?: CvStructured | null
  initialTemplateId?: string | null
  onClose: () => void
  onUse: (cv: CvStructured, templateId: string) => void
}) {
  if (!open) return null
  return createPortal(
    <Inner initial={initial} initialTemplateId={initialTemplateId} onClose={onClose} onUse={onUse} />,
    document.body,
  )
}

function Inner({ initial, initialTemplateId, onClose, onUse }: {
  initial?: CvStructured | null
  initialTemplateId?: string | null
  onClose: () => void
  onUse: (cv: CvStructured, templateId: string) => void
}) {
  const [draft] = useState(loadCvBuilderDraft)
  const [step, setStep] = useState<'gallery' | 'form'>(initial ? 'form' : 'gallery')
  const [templateId, setTemplateId] = useState(initialTemplateId ?? draft?.templateId ?? DEFAULT_TEMPLATE_ID)
  const history = useCvHistory<CvStructured>(() => initial ?? draft?.cv ?? emptyCv())
  const cv = history.value
  const [mobileTab, setMobileTab] = useState<'form' | 'preview'>('form')
  // "Unsaved" = changed since the modal opened and not yet handed back with "Dùng CV này".
  const [baseline, setBaseline] = useState(() => JSON.stringify(cv))
  const dirty = JSON.stringify(cv) !== baseline
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = window.setTimeout(() => saveCvBuilderDraft({ cv, templateId }), 500)
    return () => window.clearTimeout(t)
  }, [cv, templateId])

  useUndoShortcuts(history.undo, history.redo, step === 'form')

  const requestClose = () => {
    if (dirty && !window.confirm('Bạn có thay đổi chưa dùng cho phân tích. Đóng trình tạo CV?\n(Bản nháp vẫn được lưu trên trình duyệt này.)')) return
    onClose()
  }
  const closeRef = useRef(requestClose)
  closeRef.current = requestClose

  useEffect(() => {
    const restore = document.activeElement as HTMLElement | null
    const root = dialog.current
    root?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { closeRef.current(); return }
      if (e.key !== 'Tab' || !root) return
      // Keep keyboard focus inside the dialog.
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
      restore?.focus?.()
    }
  }, [])

  const startOver = () => {
    if (!isCvEmpty(cv) && !window.confirm('Xóa toàn bộ nội dung đang điền và bắt đầu CV mới?')) return
    clearCvBuilderDraft()
    history.reset(emptyCv())
    setBaseline(JSON.stringify(emptyCv()))
    setStep('gallery')
  }

  const { filled, total } = filledSections(cv)
  const empty = isCvEmpty(cv)
  const thin = !empty && approxLength(cv) < 300

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-fade-in"
      onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="cv-builder-title"
        className="bg-ns-card border border-ns rounded-2xl w-full max-w-6xl h-[92vh] flex flex-col shadow-xl">
        <header className="flex items-center justify-between gap-3 px-5 py-3 border-b border-ns">
          <div className="min-w-0">
            <h2 id="cv-builder-title" className="font-heading font-semibold text-ns-primary">Tạo CV từ template</h2>
            <p className="text-ns-faint text-xs">Không bắt buộc điền đủ, mục trống sẽ được ẩn · {filled}/{total} mục</p>
          </div>
          <div className="flex items-center gap-1">
            {step === 'form' && <>
              <button type="button" onClick={history.undo} disabled={!history.canUndo} aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)"
                className="p-2 rounded-lg hover:bg-ns-raised cursor-pointer text-ns-muted disabled:opacity-40 disabled:cursor-not-allowed"><Undo2 size={17} /></button>
              <button type="button" onClick={history.redo} disabled={!history.canRedo} aria-label="Làm lại" title="Làm lại (Ctrl+Shift+Z)"
                className="p-2 rounded-lg hover:bg-ns-raised cursor-pointer text-ns-muted disabled:opacity-40 disabled:cursor-not-allowed"><Redo2 size={17} /></button>
            </>}
            <button type="button" onClick={onClose} aria-label="Đóng" className="p-2 rounded-lg hover:bg-ns-raised cursor-pointer text-ns-muted">
              <X size={18} />
            </button>
          </div>
        </header>

        {step === 'gallery' ? (
          <TemplateGallery value={templateId} onChange={setTemplateId} onNext={() => setStep('form')} />
        ) : (
          <>
            <div className="lg:hidden flex gap-2 p-2 border-b border-ns">
              {(['form', 'preview'] as const).map(k => (
                <button key={k} type="button" onClick={() => setMobileTab(k)} aria-pressed={mobileTab === k}
                  className={`flex-1 py-1.5 rounded-lg text-sm cursor-pointer ${mobileTab === k ? 'bg-blue-600 text-white' : 'text-ns-muted'}`}>
                  {k === 'form' ? 'Điền thông tin' : 'Xem trước'}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 grid lg:grid-cols-2">
              <div className={`overflow-y-auto p-5 ${mobileTab === 'preview' ? 'hidden lg:block' : ''}`}>
                <CvForm value={cv} onChange={next => history.set(next)} />
              </div>
              <div className={`overflow-y-auto p-5 bg-ns-page ${mobileTab === 'form' ? 'hidden lg:block' : ''}`}>
                {empty
                  ? <p className="text-ns-faint text-sm text-center mt-10">Bản xem trước sẽ hiện khi bạn bắt đầu điền.</p>
                  : <CvRenderer cv={cv} templateId={templateId} />}
              </div>
            </div>
          </>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-ns">
          <div className="text-xs flex items-center gap-3">
            <button type="button" onClick={startOver}
              className="inline-flex items-center gap-1 text-ns-muted hover:text-red-400 cursor-pointer">
              <FilePlus2 size={14} /> Tạo CV mới
            </button>
            {step === 'form' && thin && <span className="text-amber-500">CV khá ngắn, kết quả phân tích có thể chưa chính xác.</span>}
            {step === 'form' && empty && <span className="text-ns-faint">Điền ít nhất một thông tin để dùng hoặc tải CV.</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {step === 'form' && (
              <button type="button" onClick={() => setStep('gallery')}
                className="border border-ns px-4 py-2 rounded-xl text-sm text-ns-secondary cursor-pointer hover:bg-ns-raised">
                Đổi template
              </button>
            )}
            {step === 'form' && (
              <CvDownloadMenu cv={empty ? null : compactCv(cv)} templateId={templateId} direction="up"
                disabledReason={empty ? 'Điền ít nhất một thông tin để tải CV' : undefined} />
            )}
            {step === 'form' && (
              <button type="button" disabled={empty} onClick={() => { setBaseline(JSON.stringify(cv)); onUse(compactCv(cv), templateId) }}
                className="btn-primary text-sm disabled:opacity-50 disabled:cursor-not-allowed">
                Dùng CV này
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
