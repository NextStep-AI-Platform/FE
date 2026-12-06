import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import type { Box } from '../../lib/pdfEdit'

export interface PreviewMark { box: Box; tone: 'ok' | 'warn'; key: string; title: string }

/**
 * One page of a PDF drawn with pdf.js into a canvas, with boxes over the edited (green) and the
 * not-applied (orange) places. Boxes are in PDF units, origin at the bottom left.
 */
export default function PdfPagePreview({ pdf, marks, page, onPage, focus }: {
  pdf: Uint8Array
  marks: PreviewMark[]
  page: number
  onPage: (page: number) => void
  focus?: string | null
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [geom, setGeom] = useState<{ scale: number; height: number; pages: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const update = () => setWidth(Math.min(el.clientWidth, 900))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (!width || !canvas.current) return
    let cancelled = false
    setFailed(false)
    void (async () => {
      try {
        const { renderPdfPage } = await import('../../lib/pdfEdit/browser')
        const g = await renderPdfPage(pdf, page, canvas.current!, width)
        if (!cancelled) setGeom(g)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => { cancelled = true }
  }, [pdf, page, width])

  // Bring the focused box into view inside the scrolling preview.
  useEffect(() => {
    if (!focus || !geom) return
    const el = wrap.current?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(focus)}"]`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focus, geom, page])

  const pages = geom?.pages ?? 1
  const onThisPage = marks.filter(m => m.box.page === page)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-ns-secondary">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 0} aria-label="Trang trước"
          className="p-1 rounded border border-ns disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"><ChevronLeft size={14} /></button>
        <span>Trang {page + 1}/{pages}</span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pages - 1} aria-label="Trang sau"
          className="p-1 rounded border border-ns disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"><ChevronRight size={14} /></button>
        {marks.length > 0 && <span className="ml-auto flex gap-3">
          <span className="inline-flex items-center gap-1"><i className="w-3 h-3 border-2 border-green-500 rounded-sm" /> Đã sửa</span>
          <span className="inline-flex items-center gap-1"><i className="w-3 h-3 border-2 border-orange-500 rounded-sm" /> Chưa sửa được</span>
        </span>}
      </div>
      <div ref={wrap} className="w-full overflow-auto max-h-[75vh] bg-ns-raised rounded-lg">
        <div className="relative mx-auto bg-white" style={{ width: width || undefined }}>
          <canvas ref={canvas} className="block w-full h-auto" aria-label={`Trang ${page + 1} của bản xem trước`} />
          {!geom && !failed && <div className="absolute inset-0 flex items-center justify-center text-ns-faint"><Loader2 className="animate-spin" size={18} /></div>}
          {failed && <p className="p-4 text-sm text-orange-500">Không vẽ được trang này để xem trước.</p>}
          {geom && onThisPage.map(m => {
            const s = geom.scale
            const pad = 2
            return (
              <div key={m.key} title={m.title} data-mark={m.key}
                className={`absolute rounded-sm pointer-events-auto ${m.tone === 'ok' ? 'border-green-500 bg-green-500/10' : 'border-orange-500 bg-orange-500/10'} ${focus === m.key ? 'border-[3px] animate-pulse' : 'border-2'}`}
                style={{
                  left: m.box.x0 * s - pad, top: (geom.height - m.box.y1) * s - pad,
                  width: (m.box.x1 - m.box.x0) * s + 2 * pad, height: (m.box.y1 - m.box.y0) * s + 2 * pad,
                }} />
            )
          })}
        </div>
      </div>
    </div>
  )
}
