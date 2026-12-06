import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { AlertCircle, Check, ChevronDown, FileText, Loader2, Palette, X } from 'lucide-react'
import type { CvChange, CvStructured } from '../../types/cvStructured'
import type { Box, ChangeReport, PdfEditOutcome } from '../../lib/pdfEdit'
import {
  ERROR_LABEL, REASON_LABEL, REASON_ORDER, editedPdfName, groupByChange, jdMatch, markKeywords, pathLabel,
} from '../../lib/pdfEdit/labels'
import PdfPagePreview, { type PreviewMark } from './PdfPagePreview'

export interface OriginalPdfExportHandle { pick(): void }

interface Result {
  outcome: PdfEditOutcome
  file: File
  source: Uint8Array
  fileWarning: string | null
  cv: CvStructured
}

/** Share of accepted suggestions applied below which the "rebuild in the original style" option is offered. */
export const REBUILD_THRESHOLD = 0.6

const keyOf = (r: ChangeReport) => `${r.kind}:${r.path}`

/**
 * "PDF giữ bố cục gốc": the user picks their own PDF again, the edits are written into that file
 * in the browser (the file is never uploaded), then a highlighted preview and a report per AI
 * suggestion are shown before download.
 */
export default function OriginalPdfExport({ ref, original, edited, sourceFile, onEditField, changes = [], pendingConfirm = 0, keywords = [], onRebuild }: {
  ref?: Ref<OriginalPdfExportHandle>
  original: CvStructured | null | undefined
  edited: CvStructured | null
  sourceFile?: { fileName?: string; fileSize?: number }
  onEditField: (path: string, reason: 'unfit' | 'not-found') => void
  /** Suggestions the user accepted (or edited); reports are counted per suggestion. */
  changes?: CvChange[]
  /** Suggestions still waiting for the user's confirmation: not written into the file. */
  pendingConfirm?: number
  /** JD keywords, to show which ones an ATS reads from the output file. */
  keywords?: string[]
  /** Offer to rebuild the CV in a template styled after the original PDF. */
  onRebuild?: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<{ text: string; file?: File; rebuild: boolean } | null>(null)
  const [seen, setSeen] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [showAts, setShowAts] = useState(false)
  const [picks, setPicks] = useState<Record<string, number>>({})
  const [choice, setChoice] = useState<Record<string, number>>({})
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [view, setView] = useState<'after' | 'before'>('after')
  const [page, setPage] = useState(0)
  const [focus, setFocus] = useState<string | null>(null)
  const [candidateFocus, setCandidateFocus] = useState<Box | null>(null)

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

  const run = async (file: File, nextPicks: Record<string, number> = {}) => {
    if (!original || !edited) return
    setBusy(true)
    setError(null)
    setSeen(false)
    setShowAts(false)
    try {
      const { editOriginalPdfInBrowser } = await import('../../lib/pdfEdit/browser')
      const outcome = await editOriginalPdfInBrowser(file, original, edited, { picks: nextPicks })
      if (outcome.status === 'failed' && outcome.error && !outcome.reports.length) {
        setResult(null)
        setError({ text: ERROR_LABEL[outcome.error] ?? ERROR_LABEL.unreadable, file,
          rebuild: outcome.error === 'scanned' || outcome.error === 'encrypted' })
        return
      }
      const differs = sourceFile?.fileName && (file.name !== sourceFile.fileName
        || (sourceFile.fileSize !== undefined && sourceFile.fileSize > 0 && file.size !== sourceFile.fileSize))
      setPicks(nextPicks)
      setResult({
        outcome, file, source: new Uint8Array(await file.arrayBuffer()), cv: edited,
        fileWarning: differs ? `File đã chọn (“${file.name}”) khác tên hoặc dung lượng với file đã phân tích (“${sourceFile?.fileName}”). Hãy kiểm tra kỹ bản xem trước.` : null,
      })
      const firstBox = outcome.reports.find(r => r.boxes?.length)?.boxes?.[0]
      setPage(firstBox?.page ?? 0)
      setView(outcome.pdf ? 'after' : 'before')
    } catch {
      setResult(null)
      setError({ text: ERROR_LABEL.unreadable, file, rebuild: false })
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

  const close = () => { setResult(null); setError(null); setSeen(false); setPicks({}); setChoice({}); setDismissed(new Set()) }
  const reports = useMemo(() => result?.outcome.reports ?? [], [result])
  const groups = useMemo(() => groupByChange(reports, changes), [reports, changes])
  const suggestionGroups = groups.filter(g => g.change)
  const handGroup = groups.find(g => !g.change)
  const fullyApplied = suggestionGroups.filter(g => g.status === 'applied').length
  const partly = suggestionGroups.filter(g => g.status === 'partial').length
  const skipped = reports.filter(r => r.reason !== 'applied' && !dismissed.has(keyOf(r)))
  const appliedShare = suggestionGroups.length ? fullyApplied / suggestionGroups.length
    : reports.length ? reports.filter(r => r.reason === 'applied').length / reports.length : 1
  const offerRebuild = !!onRebuild && !!result && reports.length > 0 && appliedShare < REBUILD_THRESHOLD
  const match = result && keywords.length ? jdMatch(result.outcome.atsText, keywords) : null

  const marks: PreviewMark[] = [
    ...(view === 'after' && result?.outcome.pdf
      ? reports.flatMap(r => (r.boxes ?? []).map((box, i) => ({
        box, key: `${keyOf(r)}#${i}`, tone: r.reason === 'applied' ? 'ok' as const : 'warn' as const,
        title: `${pathLabel(r.path)} · ${REASON_LABEL[r.reason]}`,
      })))
      : []),
    ...(candidateFocus && (view === 'after' || !result?.outcome.pdf)
      ? [{ box: candidateFocus, key: 'candidate', tone: 'warn' as const, title: 'Vị trí đang chọn' }] : []),
  ]
  const show = (r: ChangeReport) => {
    const box = r.boxes?.[0]
    if (!box) return
    setView('after')
    setPage(box.page)
    setFocus(`${keyOf(r)}#0`)
    setCandidateFocus(null)
  }
  const applyPicks = () => {
    if (!result) return
    void run(result.file, { ...picks, ...choice })
    setChoice({})
    setCandidateFocus(null)
  }

  return (
    <>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Chọn file PDF gốc"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setPicks({}); setDismissed(new Set()); void run(f) } }} />
      {busy && <p className="text-xs text-ns-faint inline-flex items-center gap-1 no-print" role="status">
        <Loader2 size={12} className="animate-spin" /> Đang sửa trên file PDF gốc (xử lý ngay trên máy bạn)…
      </p>}
      {error && <div className="bg-ns-card border border-orange-500/40 rounded-xl p-3 text-sm text-orange-500 flex gap-2 items-start no-print" role="alert">
        <AlertCircle size={16} className="shrink-0 mt-0.5" />
        <div className="flex-1 space-y-2">
          <p>{error.text}</p>
          {error.rebuild && onRebuild && error.file && <button type="button" onClick={() => onRebuild(error.file!)}
            className="text-xs text-blue-500 hover:underline cursor-pointer inline-flex items-center gap-1"><Palette size={13} /> Dựng lại CV theo phong cách gốc</button>}
        </div>
        <button type="button" onClick={close} aria-label="Đóng" className="cursor-pointer"><X size={14} /></button>
      </div>}
      {result && <div className="bg-ns-card border border-ns rounded-xl p-4 space-y-3 no-print">
        <div className="flex items-start gap-2">
          <FileText size={16} className="text-blue-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-ns-primary text-sm font-medium">PDF giữ bố cục gốc · {result.file.name}</p>
            <p className="text-xs text-ns-faint mt-0.5">
              {suggestionGroups.length > 0
                ? `Đã áp dụng ${fullyApplied}/${suggestionGroups.length} đề xuất${partly ? ` · ${partly} áp dụng một phần` : ''}`
                : `Đã áp dụng ${reports.filter(r => r.reason === 'applied').length}/${reports.length} thay đổi`}
              {handGroup && suggestionGroups.length > 0 ? ` · sửa tay ${handGroup.reports.filter(r => r.reason === 'applied').length}/${handGroup.reports.length}` : ''}
              . File chỉ được xử lý trên máy bạn, không tải lên máy chủ.
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Đóng" className="text-ns-faint hover:text-ns-secondary cursor-pointer"><X size={16} /></button>
        </div>
        {pendingConfirm > 0 && <p className="text-xs text-amber-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />
          {pendingConfirm} đề xuất “Cần bạn xác nhận” chưa được duyệt nên chưa đưa vào file.</p>}
        {result.fileWarning && <p className="text-xs text-orange-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />{result.fileWarning}</p>}
        {stale && <p className="text-xs text-orange-500 flex gap-1 items-start"><AlertCircle size={13} className="shrink-0 mt-0.5" />
          CV đã thay đổi sau khi tạo bản này. <button type="button" className="text-blue-500 hover:underline cursor-pointer" onClick={() => void run(result.file, picks)}>Tạo lại từ file đã chọn</button></p>}
        {offerRebuild && <div className="text-xs border border-blue-500/30 bg-blue-500/5 rounded-lg p-2 flex gap-2 items-start">
          <Palette size={14} className="text-blue-500 shrink-0 mt-0.5" />
          <p className="flex-1 text-ns-secondary">Chỉ sửa được ít đề xuất trên file gốc. Bạn có thể dựng lại toàn bộ CV bằng mẫu có màu sắc, cột và font giống bản gốc.</p>
          <button type="button" onClick={() => onRebuild!(result.file)} className="shrink-0 text-blue-500 hover:underline cursor-pointer">Dựng lại theo phong cách gốc</button>
        </div>}

        {skipped.length > 0 && <div className="space-y-1.5">
          <p className="text-xs text-ns-secondary font-medium">Chưa áp dụng vào file ({skipped.length}) — phần chữ cũ được giữ nguyên:</p>
          {REASON_ORDER.map(reason => {
            const list = skipped.filter(r => r.reason === reason)
            if (!list.length) return null
            return (
              <details key={reason} open={reason === 'ambiguous' || reason === 'unfit'} className="group border border-ns rounded-lg">
                <summary className="cursor-pointer list-none px-2 py-1.5 text-xs flex items-center gap-1 text-ns-secondary">
                  <ChevronDown size={13} className="transition-transform group-open:rotate-0 -rotate-90" />
                  <span className="text-orange-500 font-medium">{REASON_LABEL[reason]}</span> · {list.length}
                </summary>
                <ul className="space-y-1.5 max-h-64 overflow-y-auto px-2 pb-2">
                  {list.map(r => (
                    <li key={keyOf(r)} className="text-xs border border-ns rounded-lg p-2 space-y-1">
                      <div className="flex gap-2 items-start">
                        <button type="button" onClick={() => show(r)} disabled={!r.boxes?.length}
                          className="flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default">
                          <p className="text-ns-secondary"><b>{pathLabel(r.path)}</b>{r.kind === 'add' ? ' · thêm mới' : r.kind === 'delete' ? ' · xóa' : ''}</p>
                          {r.detail && <p className="text-ns-faint">{r.detail}</p>}
                          <p className="text-ns-faint truncate" title={r.next || r.old}>{r.kind === 'delete' ? `Xóa: ${r.old}` : r.next}</p>
                        </button>
                        {(reason === 'unfit' || reason === 'not-found') && <button type="button" onClick={() => onEditField(r.path, reason)}
                          className="shrink-0 text-blue-500 hover:underline cursor-pointer">{reason === 'unfit' ? 'Sửa ngắn lại' : 'Sửa nội dung'}</button>}
                        <button type="button" onClick={() => setDismissed(d => new Set(d).add(keyOf(r)))}
                          className="shrink-0 text-ns-faint hover:underline cursor-pointer">Bỏ qua</button>
                      </div>
                      {reason === 'ambiguous' && r.candidates && r.candidates.length > 0 && <fieldset className="space-y-1">
                        <legend className="text-ns-faint">Chọn vị trí cần sửa:</legend>
                        {r.candidates.map(c => (
                          <label key={c.s} className="flex gap-1.5 items-start cursor-pointer">
                            <input type="radio" name={`pick-${r.path}`} checked={choice[r.path] === c.s}
                              onChange={() => {
                                setChoice(ch => ({ ...ch, [r.path]: c.s }))
                                if (c.box) { setView(result.outcome.pdf ? 'after' : 'before'); setPage(c.box.page); setCandidateFocus(c.box) }
                              }} className="mt-0.5" />
                            <span className="text-ns-secondary">Trang {c.page}: <span className="text-ns-faint">{c.before}<b className="text-ns-primary">{c.match}</b>{c.after}</span></span>
                          </label>
                        ))}
                      </fieldset>}
                    </li>
                  ))}
                </ul>
              </details>
            )
          })}
          {Object.keys(choice).length > 0 && <button type="button" onClick={applyPicks} disabled={busy}
            className="btn-primary text-xs disabled:opacity-50">Áp dụng {Object.keys(choice).length} vị trí đã chọn</button>}
        </div>}

        <div className="flex gap-1 text-xs" role="tablist" aria-label="Bản xem trước">
          {(['after', 'before'] as const).map(v => (
            <button key={v} type="button" role="tab" aria-selected={view === v} disabled={v === 'after' && !result.outcome.pdf}
              onClick={() => setView(v)}
              className={`px-2 py-1 rounded-md border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${view === v ? 'border-blue-500 text-blue-500' : 'border-ns text-ns-secondary'}`}>
              {v === 'after' ? 'Sau khi sửa' : 'Bản gốc'}
            </button>
          ))}
        </div>
        <PdfPagePreview pdf={view === 'after' && result.outcome.pdf ? result.outcome.pdf : result.source}
          marks={marks} page={page} onPage={setPage} focus={candidateFocus ? 'candidate' : focus} />

        {previewUrl ? <>
          <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 text-xs underline">Mở bản xem trước trong tab mới</a>
          {match && <div className="text-xs space-y-1">
            <p className="text-ns-secondary">Từ khóa JD mà ATS đọc được từ file này: <b>{match.hit.length}/{match.hit.length + match.missing.length}</b></p>
            {match.missing.length > 0 && <p className="text-ns-faint">Chưa có: {match.missing.join(', ')}</p>}
          </div>}
          <div>
            <button type="button" onClick={() => setShowAts(v => !v)} aria-expanded={showAts}
              className="text-xs text-blue-500 hover:underline cursor-pointer">{showAts ? 'Ẩn' : 'Xem'} văn bản ATS đọc được từ file này</button>
            {showAts && <pre className="mt-2 text-xs text-ns-muted bg-ns-raised rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap">
              {markKeywords(result.outcome.atsText, match?.hit ?? []).map((part, i) => part.mark
                ? <mark key={i} className="bg-green-500/25 text-inherit rounded-sm">{part.text}</mark> : part.text)}
            </pre>}
          </div>
          <label className="flex gap-2 items-center text-sm text-ns-secondary">
            <input type="checkbox" checked={seen} onChange={e => setSeen(e.target.checked)} /> Tôi đã xem bản PDF này
          </label>
          <button type="button" onClick={download} disabled={!seen || stale} className="btn-primary text-sm disabled:opacity-50 inline-flex items-center gap-1.5">
            <Check size={14} /> Tải {editedPdfName(result.cv)}
          </button>
        </> : <p className="text-sm text-ns-muted">
          Chưa có thay đổi nào áp dụng được vào file gốc{reports.length ? '' : ' (CV chưa khác bản gốc)'}. Bạn có thể sửa lại các mục trên, chọn vị trí, hoặc dùng "PDF đúng mẫu".
        </p>}
      </div>}
    </>
  )
}
