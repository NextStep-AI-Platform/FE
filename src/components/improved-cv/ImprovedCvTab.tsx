import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Download, Loader2, Printer, RefreshCw, Sparkles } from 'lucide-react'
import ChangeItem from './ChangeItem'
import CvRenderer from '../cv-builder/CvRenderer'
import CvForm from '../cv-builder/CvForm'
import { CV_TEMPLATES } from '../../data/cvTemplates'
import { USE_API } from '../../lib/config'
import { getCvRevision, prepareBuiltinCvExport, retryCvRevision, saveCvDraft } from '../../lib/api/cvRevision'
import type { CvExportArtifact, CvExportFormat } from '../../lib/cvExportArchive'
import { canDownloadCvExport } from '../../lib/cvExportArchive'
import { applyChanges, defaultDecisions, getPath, hasPlaceholder, keywordCoverage, normalizeCv, setPath } from '../../lib/cvStructured'
import { ApiError } from '../../lib/api/client'
import { useToast } from '../../contexts/ToastContext'
import type { CVAnalysisResult } from '../../types'
import type { CvDecision, CvRevisionResponse, CvStructured } from '../../types/cvStructured'

const POLL_MS = 3000
const POLL_MAX_MS = 120_000

export default function ImprovedCvTab({ analysisId, result, localRevision }: {
  analysisId: string
  result?: CVAnalysisResult
  localRevision?: CvRevisionResponse
}) {
  const toast = useToast()
  const [data, setData] = useState<CvRevisionResponse | null>(USE_API ? null : localRevision ?? { status: 'unavailable' } as CvRevisionResponse)
  const [decisions, setDecisions] = useState<Record<string, CvDecision>>(() =>
    !USE_API && localRevision ? defaultDecisions(localRevision.changes) : {})
  const [templateId, setTemplateId] = useState<string | null>(localRevision?.templateId ?? null)
  const [draftCv, setDraftCv] = useState<CvStructured | null>(null)
  const [draftVersion, setDraftVersion] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [editing, setEditing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const editCounter = useRef(0)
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
        setDecisions(r.decisions ?? {})
        setDraftCv(normalizeCv(r.draftStructured ?? r.originalStructured))
        setDraftVersion(r.draftVersion ?? 0)
        setDirty(false)
        setConflict(false)
      }
      if (r.status === 'pending') {
        if (Date.now() - started < POLL_MAX_MS) timer = window.setTimeout(load, POLL_MS)
        else setTimedOut(true)
      }
    }
    load()
    return () => { ctrl.abort(); window.clearTimeout(timer) }
  }, [analysisId, reloadKey])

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

  const markDirty = () => {
    editCounter.current += 1
    setDirty(true)
    setPrepared(null)
    setPreviewSeen(false)
  }
  const decide = (cid: string, d: CvDecision) => {
    setDecisions(s => ({ ...s, [cid]: d }))
    if (USE_API && data.originalStructured) {
      const change = data.changes.find(c => c.id === cid)
      if (change) setDraftCv(current => {
        const base = current ?? data.originalStructured!
        if (d.state !== 'rejected') return applyChanges(base, [change], { [cid]: d })
        const next = structuredClone(base)
        try { setPath(next, change.path, getPath(data.originalStructured!, change.path)) } catch { /* stale path */ }
        return next
      })
    }
    markDirty()
  }
  const acceptSafe = () => {
    const next = { ...defaultDecisions(data.changes), ...decisions }
    setDecisions(next)
    if (USE_API && data.originalStructured) setDraftCv(current => applyChanges(current ?? data.originalStructured!, data.changes, next))
    markDirty()
  }
  const saveDraft = async () => {
    if (!draftCv || !templateId || saving || conflict) return
    const sequence = editCounter.current
    setSaving(true)
    try {
      const saved = await saveCvDraft(analysisId, draftCv, decisions, templateId, draftVersion)
      setDraftVersion(saved.draftVersion)
      setPrepared(null)
      setPreviewSeen(false)
      if (editCounter.current === sequence) setDirty(false)
      toast.success('Đã lưu CV', 'Bản nháp đã được lưu trên máy chủ.')
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true)
        toast.error('Bản nháp đã thay đổi', 'Tải lại để xem bản mới nhất trước khi sửa tiếp.')
      } else toast.error('Chưa lưu được CV', 'Vui lòng thử lại.')
    } finally { setSaving(false) }
  }
  const before = data.originalStructured ? keywordCoverage(data.originalStructured, keywords) : null
  const after = finalCv ? keywordCoverage(finalCv, keywords) : null
  const acceptedCount = Object.values(decisions).filter(d => d.state !== 'rejected').length
  const pendingConfirm = data.changes.filter(c => c.needsUserConfirmation && !decisions[c.id]).length
  const unresolved = data.changes.some(c => {
    const d = decisions[c.id]
    return d && d.state !== 'rejected' && hasPlaceholder(d.state === 'edited' ? d.value : c.after)
  })

  const prepareExport = async () => {
    if (!USE_API) { toast.info('Chế độ demo', 'Xuất file cần kết nối API.'); return }
    setDownloading(true)
    try {
      if (dirty || conflict || draftVersion === 0 || !templateId) {
        toast.error('Chưa thể xuất', 'Hãy lưu bản nháp trước khi xem file xuất.'); return
      }
      const artifact = await prepareBuiltinCvExport(analysisId, templateId, draftVersion, exportFormat)
      setPrepared(artifact)
      setPreviewSeen(false)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DRAFT_VERSION_CONFLICT') {
        setConflict(true)
        toast.error('Bản nháp đã thay đổi', 'Tải lại bản mới nhất trước khi xuất file.')
      } else toast.error('Không tạo được file', 'Vui lòng thử lại sau.')
    } finally {
      setDownloading(false)
    }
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

  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-6">
      <div className="min-w-0 space-y-3">
        <div className="bg-ns-card border border-ns rounded-xl p-3 flex flex-wrap items-center gap-2 no-print">
          <select value={templateId ?? 'ats-classic'} onChange={e => { setTemplateId(e.target.value); markDirty() }}
            className="input-field text-xs py-1.5 !w-auto cursor-pointer" aria-label="Mẫu CV">
            {CV_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {USE_API && <button type="button" onClick={() => setEditing(value => !value)} className="text-xs px-3 py-1.5 rounded-lg border border-ns text-ns-secondary">
            {editing ? 'Xem bản nháp' : 'Sửa toàn bộ CV'}
          </button>}
          {USE_API && <button type="button" onClick={() => void saveDraft()} disabled={!dirty || saving || conflict}
            className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 text-white disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu bản nháp'}</button>}
          {conflict && <button type="button" onClick={() => setReloadKey(k => k + 1)} className="text-xs text-orange-500 underline">Tải bản mới nhất</button>}
          {USE_API && <select value={exportFormat} onChange={e => { setExportFormat(e.target.value as CvExportFormat); setPrepared(null); setPreviewSeen(false) }}
            className="input-field text-xs py-1.5 !w-auto" aria-label="Định dạng file xuất">
            <option value="docx">DOCX</option><option value="pdf">PDF</option>
          </select>}
          <button type="button" onClick={prepareExport} disabled={downloading || (USE_API && (dirty || conflict || draftVersion === 0))}
            className="text-xs px-3 py-1.5 rounded-lg border border-ns text-ns-secondary hover:bg-ns-raised inline-flex items-center gap-1 cursor-pointer disabled:opacity-50">
            {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Tạo file & xem trước
          </button>
          {!USE_API && <button type="button" onClick={() => window.print()}
            className="text-xs px-3 py-1.5 rounded-lg border border-ns text-ns-secondary hover:bg-ns-raised inline-flex items-center gap-1 cursor-pointer">
            <Printer size={13} /> In / Lưu PDF
          </button>}
          {before && after && before.total > 0 && (
            <span className="ml-auto text-xs text-ns-muted">
              Từ khóa JD: <b className="text-ns-secondary">{before.hit}/{before.total}</b> → <b className="text-green-500">{after.hit}/{after.total}</b>
            </span>
          )}
        </div>
        {USE_API && prepared && previewUrl && <div className="bg-ns-card border border-ns rounded-xl p-4 space-y-3 no-print">
          <p className="text-ns-primary text-sm font-medium">Xem trước PDF từ chính file xuất · bản nháp v{prepared.manifest.draftVersion}</p>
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
        </div>}
        {USE_API && !editing && !prepared && <p className="text-xs text-ns-faint">Hình CV dưới đây là bản nháp trên trình duyệt. Chọn “Tạo file & xem trước” để xem PDF từ file sẽ tải.</p>}
        {unresolved && (
          <p className="text-xs text-orange-500 flex items-center gap-1"><AlertCircle size={13} /> Còn nội dung "[Bổ sung nếu có...]" chưa sửa. Dòng đó sẽ bị bỏ khi tải về.</p>
        )}
        {editing && draftCv ? <CvForm value={draftCv} onChange={cv => { setDraftCv(cv); markDirty() }} /> :
          finalCv && <CvRenderer cv={finalCv} templateId={templateId} highlightPaths={appliedPaths} />}
      </div>

      <aside className="space-y-3 lg:max-h-[85vh] lg:overflow-y-auto lg:pr-1 no-print">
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
      </aside>
    </div>
  )
}
