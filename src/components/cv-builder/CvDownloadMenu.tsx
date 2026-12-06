import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, FileDown, Loader2 } from 'lucide-react'
import { useToast } from '../../contexts/ToastContext'
import type { CvStructured } from '../../types/cvStructured'

export interface CvDownloadExtra {
  label: string
  description: string
  onSelect: () => void
  disabledReason?: string
}

/**
 * "Tải CV" menu. The first item prints the CV exactly as the chosen template (photo, colors,
 * skill bars) through the browser's "Save as PDF"; callers may add the server ATS export.
 */
export default function CvDownloadMenu({ cv, templateId, disabledReason, extra, align = 'right', direction = 'down' }: {
  cv: CvStructured | null
  templateId: string | null | undefined
  disabledReason?: string
  extra?: CvDownloadExtra | CvDownloadExtra[]
  align?: 'left' | 'right'
  direction?: 'up' | 'down'
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [printing, setPrinting] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true) }
  }, [open])

  const printPdf = async () => {
    if (!cv) return
    setOpen(false)
    setPrinting(true)
    try {
      const { printCvPdf } = await import('../../lib/printCv')
      await printCvPdf(cv, templateId)
    } catch {
      toast.error('Không mở được hộp thoại in', 'Hãy thử lại hoặc dùng trình duyệt Chrome/Edge.')
    } finally {
      setPrinting(false)
    }
  }

  const disabled = !cv || !!disabledReason
  const extras = extra ? (Array.isArray(extra) ? extra : [extra]) : []
  return (
    <div ref={box} className="relative inline-block">
      <button type="button" disabled={disabled || printing} onClick={() => setOpen(o => !o)}
        aria-haspopup="menu" aria-expanded={open} title={disabledReason}
        className="text-sm px-4 py-2 rounded-xl border border-ns text-ns-secondary hover:bg-ns-raised inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
        {printing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Tải CV <ChevronDown size={14} />
      </button>
      {open && (
        <div role="menu" className={`absolute z-20 w-72 bg-ns-card border border-ns rounded-xl shadow-xl p-1.5 ${
          align === 'right' ? 'right-0' : 'left-0'} ${direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
          <MenuItem title="PDF đúng mẫu" onClick={() => void printPdf()}
            description="Giữ ảnh, màu và bố cục như bản xem trước. Trong hộp thoại in, chọn “Lưu dưới dạng PDF”." />
          {extras.map(item => (
            <MenuItem key={item.label} title={item.label} description={item.disabledReason ?? item.description}
              disabled={!!item.disabledReason} onClick={() => { setOpen(false); item.onSelect() }} />
          ))}
        </div>
      )}
    </div>
  )
}

function MenuItem({ title, description, disabled, onClick }: { title: string; description: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onClick}
      className="w-full text-left flex gap-2.5 p-2.5 rounded-lg hover:bg-ns-raised cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
      <FileDown size={16} className="text-blue-400 shrink-0 mt-0.5" />
      <span className="min-w-0">
        <span className="block text-sm text-ns-primary font-medium">{title}</span>
        <span className="block text-xs text-ns-faint mt-0.5">{description}</span>
      </span>
    </button>
  )
}
