import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Loader2, Palette, Printer, X } from 'lucide-react'
import CvRenderer from '../cv-builder/CvRenderer'
import PdfPagePreview from './PdfPagePreview'
import { originalMatchTemplate, type OriginalStyle } from '../../data/cvTemplates'
import type { CvStructured } from '../../types/cvStructured'

const FALLBACK: OriginalStyle = {
  accent: '#1e3a5f', layout: 'single', sidebarPosition: 'left', sidebarWidth: 1 / 3, sidebarStyle: 'plain',
  font: 'sans', headerAlign: 'left', bodySize: 10.5, sectionOrder: [], photo: false,
}

/**
 * "Dựng lại theo phong cách gốc": the whole improved CV in a template that follows the uploaded
 * PDF's columns, sidebar, colors, font and section order, shown next to page 1 of the original,
 * then printed to PDF like "PDF đúng mẫu".
 */
export default function OriginalStyleRebuild({ file, cv, onClose }: { file: File; cv: CvStructured; onClose: () => void }) {
  const [style, setStyle] = useState<OriginalStyle | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [source, setSource] = useState<Uint8Array | null>(null)
  const [page, setPage] = useState(0)
  const [printing, setPrinting] = useState(false)

  useEffect(() => {
    let cancelled = false
    setStyle(null)
    void (async () => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const { extractStyleInBrowser } = await import('../../lib/pdfEdit/browser')
      const found = await extractStyleInBrowser(file)
      if (cancelled) return
      setSource(bytes)
      setUnreadable(!found)
      setStyle(found ?? FALLBACK)
    })()
    return () => { cancelled = true }
  }, [file])

  const template = useMemo(() => (style ? originalMatchTemplate(style) : null), [style])

  const print = async () => {
    if (!template) return
    setPrinting(true)
    try {
      const { printCvPdf } = await import('../../lib/printCv')
      await printCvPdf(cv, null, template)
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="bg-ns-card border border-ns rounded-xl p-4 space-y-3 no-print">
      <div className="flex items-start gap-2">
        <Palette size={16} className="text-blue-400 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-ns-primary text-sm font-medium">Dựng lại theo phong cách gốc · {file.name}</p>
          <p className="text-xs text-ns-faint mt-0.5">Toàn bộ CV đã cải thiện được trình bày lại bằng mẫu có cột, màu, font và thứ tự mục giống file gốc. Đây là bản dựng mới, không phải file gốc.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Đóng" className="text-ns-faint hover:text-ns-secondary cursor-pointer"><X size={16} /></button>
      </div>
      {!style && <p className="text-xs text-ns-faint inline-flex items-center gap-1" role="status"><Loader2 size={12} className="animate-spin" /> Đang đọc phong cách của file gốc…</p>}
      {unreadable && <p className="text-xs text-orange-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />
        Không đọc được phong cách của file này nên dùng kiểu mặc định. Bạn có thể đổi màu nhấn bên dưới.</p>}
      {style && template && <>
        <div className="flex flex-wrap gap-3 items-center text-xs text-ns-secondary">
          <label className="inline-flex items-center gap-1.5">Màu nhấn
            <input type="color" value={template.colors!.accent} aria-label="Màu nhấn"
              onChange={e => setStyle(s => s && (s.sidebarStyle === 'filled' && s.layout === 'two-column'
                ? { ...s, sidebarColor: e.target.value } : { ...s, accent: e.target.value }))} />
          </label>
          <label className="inline-flex items-center gap-1.5">Bố cục
            <select value={style.layout} onChange={e => setStyle(s => s && { ...s, layout: e.target.value as OriginalStyle['layout'] })}
              className="bg-ns-raised border border-ns rounded px-1 py-0.5">
              <option value="single">Một cột</option>
              <option value="two-column">Hai cột</option>
            </select>
          </label>
          <span className="text-ns-faint">Font: {style.font === 'serif' ? 'có chân' : 'không chân'} · {style.layout === 'two-column' ? `cột phụ bên ${style.sidebarPosition === 'left' ? 'trái' : 'phải'}` : 'một cột'}</span>
        </div>
        <div className="grid lg:grid-cols-2 gap-4 items-start">
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-ns-faint">File gốc</p>
            {source && <PdfPagePreview pdf={source} marks={[]} page={page} onPage={setPage} />}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-ns-faint">Bản dựng lại</p>
            <div className="max-h-[75vh] overflow-auto rounded-lg bg-ns-raised p-2">
              <CvRenderer cv={cv} template={template} />
            </div>
          </div>
        </div>
        <button type="button" onClick={() => void print()} disabled={printing} className="btn-primary text-sm disabled:opacity-50 inline-flex items-center gap-1.5">
          {printing ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} In / lưu PDF bản dựng lại
        </button>
        <p className="text-xs text-ns-faint">Trong hộp thoại in, chọn “Lưu dưới dạng PDF”.</p>
      </>}
    </div>
  )
}
