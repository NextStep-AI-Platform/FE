import { ApiError, apiRequest, getAccessToken } from './client'
import { API_BASE_URL } from '../config'
import { parseCvExportArchive } from '../cvExportArchive'
import type { CvExportFormat } from '../cvExportArchive'
import type { CvDecision, CvRevisionResponse, CvStructured } from '../../types/cvStructured'

export const getCvRevision = (analysisId: string, signal?: AbortSignal) =>
  apiRequest<CvRevisionResponse>(`/analysis/${analysisId}/cv-revision`, { signal })

export const saveCvDecisions = (analysisId: string, decisions: Record<string, CvDecision>, templateId?: string) =>
  apiRequest<{ ok: true }>(`/analysis/${analysisId}/cv-revision`, {
    method: 'PATCH',
    body: JSON.stringify({ decisions, templateId }),
  })

export const saveCvDraft = (analysisId: string, draftStructured: CvStructured,
  decisions: Record<string, CvDecision>, templateId: string, expectedVersion: number) =>
  apiRequest<{ ok: true; draftVersion: number }>(`/analysis/${analysisId}/cv-revision/draft`, {
    method: 'PUT',
    body: JSON.stringify({ draftStructured, decisions, templateId, expectedVersion }),
  })

export const retryCvRevision = (analysisId: string) =>
  apiRequest<{ status: string }>(`/analysis/${analysisId}/cv-revision/retry`, { method: 'POST' })

export async function prepareBuiltinCvExport(analysisId: string, templateId: string,
  draftVersion: number, format: CvExportFormat) {
  const body = new FormData()
  body.set('layout', 'builtin')
  body.set('format', format)
  body.set('draftVersion', String(draftVersion))
  body.set('templateId', templateId)
  const url = `${API_BASE_URL}/analysis/${analysisId}/cv-revision/export`
  const request = () => fetch(url, { method: 'POST', body,
    headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } })
  let response = await request()
  if (response.status === 401) {
    await getCvRevision(analysisId)
    response = await request()
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    const detail = payload.detail
    throw new ApiError(detail?.code ?? 'CV_EXPORT_FAILED', 'CV export failed', response.status)
  }
  if (response.headers.get('content-type')?.split(';')[0] !== 'application/zip')
    throw new Error('INVALID_CV_EXPORT')
  return parseCvExportArchive(await response.arrayBuffer(), { templateId, draftVersion, format })
}

async function fetchDocx(analysisId: string, draftVersion: number) {
  return fetch(`${API_BASE_URL}/analysis/${analysisId}/cv-revision.docx?draftVersion=${draftVersion}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
  })
}

/** apiRequest always parses JSON, so binary download uses fetch directly. */
export async function downloadCvRevisionDocx(analysisId: string, draftVersion: number, fileName = 'CV-hoan-thien.docx') {
  let res = await fetchDocx(analysisId, draftVersion)
  if (res.status === 401) {
    // Let apiRequest refresh the access token, then retry once.
    await getCvRevision(analysisId)
    res = await fetchDocx(analysisId, draftVersion)
  }
  if (!res.ok) throw new Error(res.status === 409 ? 'DRAFT_VERSION_CONFLICT' : 'DOWNLOAD_FAILED')
  const unresolved = Number(res.headers.get('X-Unresolved-Placeholders') || 0)
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName })
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { unresolved }
}
