import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { AlertCircle, Check, FileText, Loader2, X } from 'lucide-react'
import type { CvStructured } from '../../types/cvStructured'
import type { PdfEditOutcome } from '../../lib/pdfEdit'
import { ERROR_LABEL, REASON_LABEL, editedPdfName, pathLabel } from '../../lib/pdfEdit/labels'

export interface OriginalPdfExportHandle { pick(): void }

interface Result { outcome: PdfEditOutcome; fileName: string; fileWarning: string | null; cv: CvStructured }

/**
 * "PDF giữ bố cục gốc": the user picks their own PDF again, the edits are written into that file
 * in the browser (the file is never uploaded), then a preview and a per-change report are shown
 * before download.
 */
export default function OriginalPdfExport({ ref, original, edited, sourceFile, onEditField }: {
  ref?: Ref<OriginalPdfExportHandle>
  original: CvStructured | null | undefined
  edited: CvStructured | null
  sourceFile?: { fileName?: string; fileSize?: number }
  onEditField: (path: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [seen, setSeen] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [showAts, setShowAts] = useState(false)

  useImperativeHandle(ref, () => ({ pick: () => input.current?.click() }), [])

  useEffect(() => {
    const pdf = result?.outcome.pdf
    if (!pdf) { setPreviewUrl(null); return }
    const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }))
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [result])

  // The preview belongs to the CV text it was made from; any later edit makes it stale.
  const stale = !!result && !!edited && JSON.stringify(result.cv) !== JSON.stringify(edited)

  const run = async (file: File) => {
    if (!original || !edited) return
    setBusy(true)
    setError(null)
    setResult(null)
    setSeen(false)
    setShowAts(false)
    try {
      const { editOriginalPdfInBrowser } = await import('../../lib/pdfEdit/browser')
      const outcome = await editOriginalPdfInBrowser(file, original, edited)
      if (outcome.status === 'failed' && outcome.error && !outcome.reports.length) {
        setError(ERROR_LABEL[outcome.error] ?? ERROR_LABEL.unreadable)
        return
      }
      const differs = sourceFile?.fileName && (file.name !== sourceFile.fileName
        || (sourceFile.fileSize !== undefined && sourceFile.fileSize > 0 && file.size !== sourceFile.fileSize))
      setResult({
        outcome, fileName: file.name, cv: edited,
        fileWarning: differs ? `File đã chọn (“${file.name}”) khác tên hoặc dung lượng với file đã phân tích (“${sourceFile?.fileName}”). Hãy kiểm tra kỹ bản xem trước.` : null,
      })
    } catch {
      setError(ERROR_LABEL.unreadable)
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    const pdf = result?.outcome.pdf
    if (!pdf || !seen || stale) return
    const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: editedPdfName(result.cv) })
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const close = () => { setResult(null); setError(null); setSeen(false) }
  const reports = result?.outcome.reports ?? []
  const applied = reports.filter(r => r.reason === 'applied')
  const skipped = reports.filter(r => r.reason !== 'applied')
  const counts = (['unfit', 'not-found', 'ambiguous', 'unsupported', 'unverified'] as const)
    .map(reason => [reason, skipped.filter(r => r.reason === reason).length] as const).filter(([, n]) => n > 0)

  return (
    <>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Chọn file PDF gốc"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f) }} />
      {busy && <p className="text-xs text-ns-faint inline-flex items-center gap-1 no-print" role="status">
        <Loader2 size={12} className="animate-spin" /> Đang sửa trên file PDF gốc (xử lý ngay trên máy bạn)…
      </p>}
      {error && <div className="bg-ns-card border border-orange-500/40 rounded-xl p-3 text-sm text-orange-500 flex gap-2 items-start no-print" role="alert">
        <AlertCircle size={16} className="shrink-0 mt-0.5" /><span className="flex-1">{error}</span>
        <button type="button" onClick={close} aria-label="Đóng" className="cursor-pointer"><X size={14} /></button>
      </div>}
      {result && <div className="bg-ns-card border border-ns rounded-xl p-4 space-y-3 no-print">
        <div className="flex items-start gap-2">
          <FileText size={16} className="text-blue-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-ns-primary text-sm font-medium">PDF giữ bố cục gốc · {result.fileName}</p>
            <p className="text-xs text-ns-faint mt-0.5">
              Đã áp dụng {applied.length}/{reports.length}
              {counts.map(([reason, n]) => ` · ${REASON_LABEL[reason]} ${n}`).join('')}
              . File chỉ được xử lý trên máy bạn, không tải lên máy chủ.
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Đóng" className="text-ns-faint hover:text-ns-secondary cursor-pointer"><X size={16} /></button>
        </div>
        {result.fileWarning && <p className="text-xs text-orange-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />{result.fileWarning}</p>}
        {stale && <p className="text-xs text-orange-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />
          CV đã thay đổi sau khi tạo bản này. Chọn lại file PDF để tạo bản mới.</p>}
        {skipped.length > 0 && <div className="space-y-1.5">
          <p className="text-xs text-ns-secondary font-medium">Chưa áp dụng vào file ({skipped.length}) — phần chữ cũ được giữ nguyên:</p>
          <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {skipped.map(r => (
              <li key={r.path} className="text-xs border border-ns rounded-lg p-2 flex gap-2 items-start">
                <div className="flex-1 min-w-0">
                  <p className="text-ns-secondary"><b>{pathLabel(r.path)}</b> · <span className="text-orange-500">{REASON_LABEL[r.reason]}</span></p>
                  {r.detail && <p className="text-ns-faint">{r.detail}</p>}
                  <p className="text-ns-faint truncate" title={r.next || r.old}>{r.kind === 'delete' ? `Xóa: ${r.old}` : r.next}</p>
                </div>
                {r.reason === 'unfit' && <button type="button" onClick={() => onEditField(r.path)}
                  className="shrink-0 text-blue-500 hover:underline cursor-pointer">Sửa ngắn lại</button>}
              </li>
            ))}
          </ul>
        </div>}
        {previewUrl ? <>
          <iframe title="Xem trước PDF giữ bố cục gốc" src={previewUrl} className="w-full h-[65vh] bg-white rounded-lg" />
          <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 text-xs underline">Mở bản xem trước trong tab mới</a>
          <div>
            <button type="button" onClick={() => setShowAts(v => !v)} aria-expanded={showAts}
              className="text-xs text-blue-500 hover:underline cursor-pointer">{showAts ? 'Ẩn' : 'Xem'} văn bản ATS đọc được từ file này</button>
            {showAts && <pre className="mt-2 text-xs text-ns-muted bg-ns-raised rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap">{result.outcome.atsText}</pre>}
          </div>
          <label className="flex gap-2 items-center text-sm text-ns-secondary">
            <input type="checkbox" checked={seen} onChange={e => setSeen(e.target.checked)} /> Tôi đã xem bản PDF này
          </label>
          <button type="button" onClick={download} disabled={!seen || stale} className="btn-primary text-sm disabled:opacity-50 inline-flex items-center gap-1.5">
            <Check size={14} /> Tải {editedPdfName(result.cv)}
          </button>
        </> : <p className="text-sm text-ns-muted">
          Chưa có thay đổi nào áp dụng được vào file gốc{reports.length ? '' : ' (CV chưa khác bản gốc)'}. Bạn có thể sửa lại các mục trên hoặc dùng "PDF đúng mẫu".
        </p>}
      </div>}
    </>
  )
}
