import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, Loader2, Redo2, RefreshCw, Sparkles, Undo2 } from 'lucide-react'
import ChangeItem from './ChangeItem'
import CvRenderer from '../cv-builder/CvRenderer'
import CvForm from '../cv-builder/CvForm'
import CvDownloadMenu, { type CvDownloadExtra } from '../cv-builder/CvDownloadMenu'
import OriginalPdfExport, { type OriginalPdfExportHandle } from './OriginalPdfExport'
import OriginalStyleRebuild from './OriginalStyleRebuild'
import { isPdfUpload, pathLabel } from '../../lib/pdfEdit/labels'
import { useCvHistory, useUndoShortcuts } from '../../hooks/useCvHistory'
import { hasManualEdit } from '../../lib/cvEditing'
import { atsLayoutName } from '../../lib/cvExportLayout'
import { CV_TEMPLATES } from '../../data/cvTemplates'
import { USE_API } from '../../lib/config'
import { getCvRevision, prepareBuiltinCvExport, retryCvRevision, saveCvDraft } from '../../lib/api/cvRevision'
import type { CvExportArtifact, CvExportFormat } from '../../lib/cvExportArchive'
import { canDownloadCvExport } from '../../lib/cvExportArchive'
import { applyChanges, defaultDecisions, getPath, hasPlaceholder, keywordCoverage, normalizeCv, setPath } from '../../lib/cvStructured'
import { ApiError } from '../../lib/api/client'
import { useToast } from '../../contexts/ToastContext'
import type { CVAnalysisResult, DocumentInput } from '../../types'
import type { CvDecision, CvRevisionResponse, CvStructured } from '../../types/cvStructured'

const POLL_MS = 3000
const POLL_MAX_MS = 120_000
const AUTOSAVE_MS = 2000

/** Undo/redo covers the CV text and the accept/reject decisions together, so they never drift apart. */
interface DraftState { cv: CvStructured | null; decisions: Record<string, CvDecision> }

const safeGet = (doc: CvStructured, path: string): unknown => { try { return getPath(doc, path) } catch { return undefined } }

export default function ImprovedCvTab({ analysisId, result, localRevision, sourceFile }: {
  analysisId: string
  result?: CVAnalysisResult
  localRevision?: CvRevisionResponse
  /** The uploaded CV file's metadata; a PDF enables "PDF giữ bố cục gốc". */
  sourceFile?: DocumentInput
}) {
  const toast = useToast()
  const [data, setData] = useState<CvRevisionResponse | null>(USE_API ? null : localRevision ?? { status: 'unavailable' } as CvRevisionResponse)
  const history = useCvHistory<DraftState>(() => ({
    cv: null, decisions: !USE_API && localRevision ? defaultDecisions(localRevision.changes) : {},
  }))
  const { cv: draftCv, decisions } = history.value
  const [templateId, setTemplateId] = useState<string | null>(localRevision?.templateId ?? null)
  const [draftVersion, setDraftVersion] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [autosaveFailed, setAutosaveFailed] = useState(false)
  const [editTick, setEditTick] = useState(0)
  const [conflict, setConflict] = useState(false)
  const [editing, setEditing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const editCounter = useRef(0)
  const editorScope = useRef<HTMLDivElement>(null)
  const originalPdf = useRef<OriginalPdfExportHandle>(null)
  const [rebuildFrom, setRebuildFrom] = useState<File | null>(null)
  const saveRef = useRef<(silent: boolean) => Promise<void>>(async () => {})
  const [reloadKey, setReloadKey] = useState(0)
  const [timedOut, setTimedOut] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [exportFormat, setExportFormat] = useState<CvExportFormat>('docx')
  const [prepared, setPrepared] = useState<CvExportArtifact | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewSeen, setPreviewSeen] = useState(false)

  useEffect(() => {
    if (!prepared) { setPreviewUrl(null); return }
    const url = URL.createObjectURL(prepared.preview)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [prepared])

  useEffect(() => {
    if (!USE_API) return
    const ctrl = new AbortController()
    let timer: number | undefined
    const started = Date.now()
    setTimedOut(false)
    const load = async () => {
      const r = await getCvRevision(analysisId, ctrl.signal).catch(() => { if (!ctrl.signal.aborted) setLoadError(true); return null })
      if (!r || ctrl.signal.aborted) return
      setLoadError(false)
      const normalized = r.originalStructured ? { ...r, originalStructured: normalizeCv(r.originalStructured) } : r
      setData(normalized)
      setTemplateId(r.templateId ?? 'ats-classic')
      setPrepared(null)
      setPreviewSeen(false)
      if (r.status === 'completed') {
        history.reset({ cv: normalizeCv(r.draftStructured ?? r.originalStructured), decisions: r.decisions ?? {} })
        setDraftVersion(r.draftVersion ?? 0)
        setDirty(false)
        setAutosaveFailed(false)
        setConflict(false)
      }
      if (r.status === 'pending') {
        if (Date.now() - started < POLL_MAX_MS) timer = window.setTimeout(load, POLL_MS)
        else setTimedOut(true)
      }
    }
    load()
    return () => { ctrl.abort(); window.clearTimeout(timer) }
  }, [analysisId, reloadKey, history.reset])

  const markDirty = useCallback(() => {
    editCounter.current += 1
    setEditTick(t => t + 1)
    setDirty(true)
    setAutosaveFailed(false)
    setPrepared(null)
    setPreviewSeen(false)
  }, [])
  const { canUndo, canRedo, undo: undoHistory, redo: redoHistory } = history
  const undo = useCallback(() => { if (canUndo) { undoHistory(); markDirty() } }, [canUndo, undoHistory, markDirty])
  const redo = useCallback(() => { if (canRedo) { redoHistory(); markDirty() } }, [canRedo, redoHistory, markDirty])
  useUndoShortcuts(undo, redo, data?.status === 'completed', editorScope)

  // Autosave 2s after the last edit; a failed save waits for the next edit (no retry loop).
  useEffect(() => {
    if (!USE_API || !dirty || conflict || saving || autosaveFailed) return
    const t = window.setTimeout(() => void saveRef.current(true), AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [editTick, dirty, conflict, saving, autosaveFailed])

  useEffect(() => {
    if (!USE_API || !dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const finalCv = useMemo(
    () => USE_API ? draftCv : (data?.originalStructured ? applyChanges(data.originalStructured, data.changes, decisions) : null),
    [data, decisions, draftCv],
  )
  const appliedPaths = useMemo(() => new Set(
    Object.entries(decisions)
      .filter(([, d]) => d.state !== 'rejected')
      .map(([cid]) => data?.changes.find(c => c.id === cid)?.path)
      .filter((p): p is string => !!p),
  ), [decisions, data])

  const keywords = useMemo(
    () => [...(result?.keywords?.matched ?? []), ...(result?.keywords?.missing ?? [])],
    [result],
  )

  if (loadError) {
    return <div role="alert" className="bg-ns-card border border-ns rounded-2xl p-8 text-center">
      <p className="text-ns-primary mb-3">Không tải được bản nháp CV.</p>
      <button type="button" onClick={() => setReloadKey(k => k + 1)} className="btn-primary text-sm">Thử lại</button>
    </div>
  }
  if (!data || data.status === 'pending') {
    return (
      <div className="bg-ns-card border border-ns rounded-2xl p-10 text-center shadow-card">
        {timedOut ? (
          <>
            <AlertCircle size={28} className="text-amber-500 mx-auto mb-3" />
            <p className="text-ns-primary font-medium mb-1">AI vẫn đang xử lý</p>
            <p className="text-ns-muted text-sm mb-4">Việc chỉnh sửa CV mất nhiều thời gian hơn dự kiến.</p>
            <button type="button" onClick={() => setReloadKey(k => k + 1)} className="btn-primary text-sm inline-flex items-center gap-2"><RefreshCw size={14} /> Kiểm tra lại</button>
          </>
        ) : (
          <>
            <Loader2 size={28} className="text-blue-400 mx-auto mb-3 animate-spin" />
            <p className="text-ns-primary font-medium mb-1">AI đang chỉnh sửa CV của bạn…</p>
            <p className="text-ns-muted text-sm">Thường mất 20–40 giây. Trang sẽ tự cập nhật.</p>
          </>
        )}
      </div>
    )
  }

  const retry = async () => {
    try {
      await retryCvRevision(analysisId)
      setData(d => (d ? { ...d, status: 'pending' } : d))
      setReloadKey(k => k + 1)
    } catch {
      toast.error('Không thể thử lại', 'Vui lòng thử lại sau ít phút.')
    }
  }

  if (data.status === 'unavailable' || data.status === 'failed') {
    return (
      <div className="bg-ns-card border border-ns rounded-2xl p-10 text-center shadow-card">
        <AlertCircle size={28} className="text-ns-faint mx-auto mb-3" />
        <p className="text-ns-primary font-medium mb-1">
          {data.status === 'failed' ? 'Chưa tạo được CV hoàn thiện' : 'Báo cáo này chưa có CV hoàn thiện'}
        </p>
        <p className="text-ns-muted text-sm mb-4">
          {data.status === 'failed' ? 'AI gặp lỗi khi chỉnh sửa CV. Kết quả phân tích vẫn được giữ nguyên.' : 'Bạn có thể yêu cầu AI tạo CV hoàn thiện từ kết quả phân tích này.'}
        </p>
        {USE_API && <button type="button" onClick={retry} className="btn-primary text-sm inline-flex items-center gap-2"><Sparkles size={14} /> {data.status === 'failed' ? 'Thử lại' : 'Tạo CV hoàn thiện'}</button>}
      </div>
    )
  }

  /** Values a suggestion may have written at this path (AI text or the user's edited suggestion). */
  const writtenAt = (path: string) => data.changes
    .filter(c => c.path === path)
    .flatMap(c => [c.after, decisions[c.id]?.value].filter(v => v !== undefined && v !== null))
  /** Field was edited by hand in "Sửa toàn bộ CV": applying a suggestion would overwrite that. */
  const manuallyEdited = (path: string) => {
    if (!USE_API || !draftCv || !data.originalStructured) return false
    const current = safeGet(draftCv, path)
    return current !== undefined && hasManualEdit(current, safeGet(data.originalStructured, path), writtenAt(path))
  }
  const confirmOverwrite = (count = 1) => window.confirm(count > 1
    ? `${count} mục bạn đã sửa tay sẽ bị ghi đè bởi đề xuất của AI. Tiếp tục?`
    : 'Bạn đã sửa tay nội dung này. Áp dụng lựa chọn sẽ ghi đè phần đã sửa. Tiếp tục?')

  const decide = (cid: string, d: CvDecision) => {
    const change = data.changes.find(c => c.id === cid)
    if (change && manuallyEdited(change.path) && !confirmOverwrite()) return
    const original = data.originalStructured
    history.set(s => {
      const nextDecisions = { ...s.decisions, [cid]: d }
      if (!USE_API || !original || !change) return { ...s, decisions: nextDecisions }
      const base = s.cv ?? original
      if (d.state !== 'rejected') return { cv: applyChanges(base, [change], { [cid]: d }), decisions: nextDecisions }
      const next = structuredClone(base)
      try { setPath(next, change.path, getPath(original, change.path)) } catch { /* stale path */ }
      return { cv: next, decisions: nextDecisions }
    }, { step: true })
    markDirty()
  }
  const acceptSafe = () => {
    const pending = data.changes.filter(c => !c.needsUserConfirmation && !decisions[c.id])
    const edited = pending.filter(c => manuallyEdited(c.path)).length
    if (edited && !confirmOverwrite(edited)) return
    const original = data.originalStructured
    history.set(s => {
      const next = { ...defaultDecisions(data.changes), ...s.decisions }
      const cv = USE_API && original ? applyChanges(s.cv ?? original, pending, next) : s.cv
      return { cv, decisions: next }
    }, { step: true })
    markDirty()
  }
  const saveDraft = async (silent = false) => {
    if (!draftCv || !templateId || saving || conflict) return
    const sequence = editCounter.current
    setSaving(true)
    try {
      const saved = await saveCvDraft(analysisId, draftCv, decisions, templateId, draftVersion)
      setDraftVersion(saved.draftVersion)
      if (editCounter.current === sequence) {
        setDirty(false)
        setPrepared(null)
        setPreviewSeen(false)
      }
      if (!silent) toast.success('Đã lưu CV', 'Bản nháp đã được lưu trên máy chủ.')
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true)
        toast.error('Bản nháp đã thay đổi', 'Tải lại để xem bản mới nhất trước khi sửa tiếp.')
      } else {
        setAutosaveFailed(true)
        if (!silent) toast.error('Chưa lưu được CV', 'Vui lòng thử lại.')
      }
    } finally { setSaving(false) }
  }
  saveRef.current = saveDraft
  const before = data.originalStructured ? keywordCoverage(data.originalStructured, keywords) : null
  const after = finalCv ? keywordCoverage(finalCv, keywords) : null
  const acceptedCount = Object.values(decisions).filter(d => d.state !== 'rejected').length
  const pendingConfirm = data.changes.filter(c => c.needsUserConfirmation && !decisions[c.id]).length
  const unresolved = data.changes.some(c => {
    const d = decisions[c.id]
    return d && d.state !== 'rejected' && hasPlaceholder(d.state === 'edited' ? d.value : c.after)
  })

  const saveStatus = conflict ? { text: 'Bản nháp đã đổi ở nơi khác', tone: 'text-orange-500' }
    : saving ? { text: 'Đang lưu…', tone: 'text-ns-faint' }
      : dirty ? { text: autosaveFailed ? 'Chưa lưu được' : 'Chưa lưu · tự lưu sau 2 giây', tone: autosaveFailed ? 'text-red-400' : 'text-amber-500' }
        : draftVersion > 0 ? { text: `Đã lưu · v${draftVersion}`, tone: 'text-green-500' } : null
  const exportBlocked = !USE_API ? 'Xuất file ATS cần kết nối máy chủ.'
    : conflict ? 'Bản nháp đã thay đổi ở nơi khác. Tải bản mới nhất trước khi xuất.'
      : dirty || saving ? 'Đang chờ lưu bản nháp, thử lại sau vài giây.'
        : draftVersion === 0 ? 'Lưu bản nháp ít nhất một lần trước khi xuất file ATS.'
          : !templateId ? 'Chọn mẫu CV trước khi xuất.' : ''
  const saveDisabled = saving || conflict || (!dirty && draftVersion > 0)

  const prepareExport = async () => {
    if (exportBlocked || !templateId) { toast.error('Chưa thể xuất', exportBlocked); return }
    setDownloading(true)
    try {
      const artifact = await prepareBuiltinCvExport(analysisId, templateId, draftVersion, exportFormat)
      setPrepared(artifact)
      setPreviewSeen(false)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DRAFT_VERSION_CONFLICT') {
        setConflict(true)
        toast.error('Bản nháp đã thay đổi', 'Tải lại bản mới nhất trước khi xuất file.')
      } else if (e instanceof ApiError && e.code === 'TEMPLATE_NOT_EXPORTABLE') {
        toast.error('Mẫu này chưa xuất được file ATS', 'Hãy dùng "PDF đúng mẫu" hoặc chọn mẫu khác.')
      } else toast.error('Không tạo được file', 'Vui lòng thử lại sau.')
    } finally {
      setDownloading(false)
    }
  }
  const editField = (path: string, reason: 'unfit' | 'not-found' = 'unfit') => {
    if (USE_API) setEditing(true)
    if (reason === 'unfit') toast.info('Hãy rút gọn mục này', `${pathLabel(path)}: nội dung mới dài hơn chỗ trống trong file gốc.`)
    else toast.info('Hãy kiểm tra mục này', `${pathLabel(path)}: không tìm thấy chữ cũ trong file PDF. Hãy sửa để khớp với file, hoặc dùng "PDF đúng mẫu".`)
  }
  const downloadPrepared = () => {
    if (!canDownloadCvExport(prepared, previewSeen, dirty, conflict, templateId, draftVersion, exportFormat) || !prepared) return
    const url = URL.createObjectURL(prepared.final)
    const link = Object.assign(document.createElement('a'), { href: url,
      download: `CV-hoan-thien-${prepared.manifest.templateId}.${prepared.manifest.format}` })
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const preview = finalCv && <CvRenderer cv={finalCv} templateId={templateId} highlightPaths={appliedPaths} />
  const iconBtn = 'p-1.5 rounded-lg border border-ns text-ns-secondary hover:bg-ns-raised cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div className={editing ? 'space-y-3' : 'grid lg:grid-cols-[1fr_360px] gap-6'}>
      <div ref={editorScope} className="min-w-0 space-y-3">
        <div className="bg-ns-card border border-ns rounded-xl p-3 space-y-2 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <select value={templateId ?? 'ats-classic'} onChange={e => { setTemplateId(e.target.value); markDirty() }}
              className="input-field text-xs py-1.5 !w-auto cursor-pointer" aria-label="Mẫu CV">
              {CV_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {USE_API && <button type="button" onClick={() => setEditing(value => !value)} aria-pressed={editing}
              className="text-xs px-3 py-1.5 rounded-lg border border-ns text-ns-secondary hover:bg-ns-raised cursor-pointer">
              {editing ? 'Xong, xem đề xuất' : 'Sửa toàn bộ CV'}
            </button>}
            <button type="button" onClick={undo} disabled={!canUndo} aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)" className={iconBtn}><Undo2 size={14} /></button>
            <button type="button" onClick={redo} disabled={!canRedo} aria-label="Làm lại" title="Làm lại (Ctrl+Shift+Z)" className={iconBtn}><Redo2 size={14} /></button>
            {USE_API && <button type="button" onClick={() => void saveDraft()} disabled={saveDisabled}
              className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 text-white disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">{saving ? 'Đang lưu…' : 'Lưu ngay'}</button>}
            {USE_API && saveStatus && (
              <span className={`text-xs inline-flex items-center gap-1 ${saveStatus.tone}`} role="status" aria-live="polite">
                {!dirty && !saving && !conflict && <Check size={12} />}{saveStatus.text}
              </span>
            )}
            {conflict && <button type="button" onClick={() => setReloadKey(k => k + 1)} className="text-xs text-orange-500 underline cursor-pointer">Tải bản mới nhất</button>}
            {autosaveFailed && !conflict && <button type="button" onClick={() => void saveDraft()} className="text-xs text-red-400 underline cursor-pointer">Thử lưu lại</button>}
            {before && after && before.total > 0 && (
              <span className="ml-auto text-xs text-ns-muted">
                Từ khóa JD: <b className="text-ns-secondary">{before.hit}/{before.total}</b> → <b className="text-green-500">{after.hit}/{after.total}</b>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-ns">
            <CvDownloadMenu cv={finalCv} templateId={templateId} align="left"
              disabledReason={finalCv ? undefined : 'Chưa có nội dung CV'}
              extra={[{
                label: `${exportFormat.toUpperCase()} chuẩn ATS`,
                description: `Bố cục ${atsLayoutName(templateId)}, không ảnh/màu, dễ đọc bởi hệ thống tuyển dụng. Xem trước rồi tải.`,
                disabledReason: exportBlocked || undefined,
                onSelect: () => void prepareExport(),
              }, ...(isPdfUpload(sourceFile) ? [{
                label: 'PDF giữ bố cục gốc',
                description: 'Chọn lại file PDF bạn đã tải lên: chỉ thay phần chữ đã sửa, giữ nguyên thiết kế. Xử lý ngay trên máy bạn.',
                disabledReason: data.originalStructured ? undefined : 'Chưa có bản CV gốc để so sánh',
                onSelect: () => originalPdf.current?.pick(),
              } satisfies CvDownloadExtra] : [])]} />
            {USE_API && <select value={exportFormat} onChange={e => { setExportFormat(e.target.value as CvExportFormat); setPrepared(null); setPreviewSeen(false) }}
              className="input-field text-xs py-1.5 !w-auto" aria-label="Định dạng file ATS">
              <option value="docx">ATS: DOCX</option><option value="pdf">ATS: PDF</option>
            </select>}
            {downloading && <span className="text-xs text-ns-faint inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Đang tạo file ATS…</span>}
            {USE_API && exportBlocked && <span className="text-xs text-ns-faint">{exportBlocked}</span>}
          </div>
        </div>
        {USE_API && prepared && previewUrl && <div className="bg-ns-card border border-ns rounded-xl p-4 space-y-3 no-print">
          <p className="text-ns-primary text-sm font-medium">Xem trước PDF từ chính file xuất · bản nháp v{prepared.manifest.draftVersion} · bố cục ATS {atsLayoutName(prepared.manifest.templateId)}</p>
          <iframe title="Xem trước CV xuất" src={previewUrl} className="w-full h-[65vh] bg-white rounded-lg" />
          <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 text-xs underline">Mở bản xem trước trong tab mới</a>
          <label className="flex gap-2 items-center text-sm text-ns-secondary">
            <input type="checkbox" checked={previewSeen} onChange={e => setPreviewSeen(e.target.checked)} /> Tôi đã xem bản PDF này
          </label>
          <button type="button" onClick={downloadPrepared}
            disabled={!canDownloadCvExport(prepared, previewSeen, dirty, conflict, templateId, draftVersion, exportFormat)}
            className="btn-primary text-sm disabled:opacity-50">
            Tải {prepared.manifest.format.toUpperCase()} đã xem trước
          </button>
          {!previewSeen && <p className="text-xs text-ns-faint">Đánh dấu “Tôi đã xem bản PDF này” để tải file.</p>}
        </div>}
        {isPdfUpload(sourceFile) && <OriginalPdfExport ref={originalPdf} original={data.originalStructured} edited={finalCv}
          sourceFile={sourceFile} onEditField={editField} keywords={keywords} pendingConfirm={pendingConfirm}
          changes={data.changes.filter(c => decisions[c.id] && decisions[c.id].state !== 'rejected')} onRebuild={setRebuildFrom} />}
        {rebuildFrom && finalCv && <OriginalStyleRebuild file={rebuildFrom} cv={finalCv} onClose={() => setRebuildFrom(null)} />}
        {unresolved && (
          <p className="text-xs text-orange-500 flex items-center gap-1"><AlertCircle size={13} /> Còn nội dung "[Bổ sung nếu có...]" chưa sửa. Dòng đó sẽ bị bỏ khi tải về.</p>
        )}
        {editing && draftCv ? (
          <>
            <p className="text-xs text-ns-faint">Đề xuất của AI tạm ẩn khi sửa toàn bộ CV. Thay đổi được tự lưu.</p>
            <div className="grid xl:grid-cols-2 gap-4 items-start">
              <div className="min-w-0">
                <CvForm value={draftCv} onChange={cv => { history.set(s => ({ ...s, cv })); markDirty() }} />
              </div>
              <div className="hidden xl:block min-w-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">{preview}</div>
            </div>
          </>
        ) : preview}
      </div>

      {!editing &&      <aside className="space-y-3 lg:max-h-[85vh] lg:overflow-y-auto lg:pr-1 no-print">
        <div className="bg-ns-card border border-ns rounded-xl p-3">
          <p className="text-ns-primary text-sm font-medium">{data.changes.length} đề xuất chỉnh sửa</p>
          <p className="text-ns-faint text-xs mt-0.5">
            Đã áp dụng {acceptedCount}{pendingConfirm > 0 ? ` · ${pendingConfirm} cần bạn xác nhận` : ''}
          </p>
          {data.changes.some(c => !c.needsUserConfirmation && !decisions[c.id]) && (
            <button type="button" onClick={acceptSafe} className="mt-2 text-xs text-blue-500 hover:underline cursor-pointer">Chấp nhận tất cả thay đổi an toàn</button>
          )}
        </div>
        {data.changes.length === 0 && (
          <p className="text-ns-muted text-sm bg-ns-card border border-ns rounded-xl p-4">AI không tìm thấy chỉnh sửa nào cần thiết cho CV này.</p>
        )}
        {data.changes.map(ch => (
          <ChangeItem key={ch.id} change={ch} decision={decisions[ch.id]} cv={data.originalStructured} onDecide={d => decide(ch.id, d)} />
        ))}
        {data.limitations.length > 0 && (
          <div className="bg-ns-card border border-ns rounded-xl p-3">
            <p className="text-ns-secondary text-xs font-medium mb-1">Lưu ý</p>
            <ul className="list-disc pl-4 text-xs text-ns-muted space-y-0.5">
              {data.limitations.map(l => <li key={l}>{l}</li>)}
            </ul>
          </div>
        )}
      </aside>}
    </div>
  )
}
