export type CvExportFormat = 'docx' | 'pdf'

export interface CvExportManifest {
  schemaVersion: 1
  layout: 'builtin'
  layoutVersion: string
  templateId: string
  draftVersion: number
  format: CvExportFormat
  finalFile: string
  previewFile: 'preview.pdf'
  finalSha256: string
  previewSha256: string
}

export interface CvExportArtifact {
  archive: Blob
  final: Blob
  preview: Blob
  manifest: CvExportManifest
}

export function canDownloadCvExport(artifact: CvExportArtifact | null, previewSeen: boolean,
  dirty: boolean, conflict: boolean, templateId: string | null, draftVersion: number,
  format: CvExportFormat): boolean {
  return !!artifact && previewSeen && !dirty && !conflict &&
    artifact.manifest.templateId === templateId && artifact.manifest.draftVersion === draftVersion &&
    artifact.manifest.format === format
}

const MAX_ARCHIVE_BYTES = 55 * 1024 * 1024

function invalid(): never { throw new Error('INVALID_CV_EXPORT') }

function readStoredZip(buffer: ArrayBuffer): Map<string, Uint8Array<ArrayBuffer>> {
  if (buffer.byteLength > MAX_ARCHIVE_BYTES || buffer.byteLength < 30) invalid()
  const view = new DataView(buffer)
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  let offset = 0
  while (offset + 4 <= buffer.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    if (files.size >= 3 || offset + 30 > buffer.byteLength) invalid()
    const flags = view.getUint16(offset + 6, true)
    const method = view.getUint16(offset + 8, true)
    const size = view.getUint32(offset + 18, true)
    const nameLength = view.getUint16(offset + 26, true)
    const extraLength = view.getUint16(offset + 28, true)
    const dataStart = offset + 30 + nameLength + extraLength
    const dataEnd = dataStart + size
    if (flags & 8 || method !== 0 || dataEnd > buffer.byteLength) invalid()
    const name = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, offset + 30, nameLength))
    if (!['CV-hoan-thien.docx', 'CV-hoan-thien.pdf', 'preview.pdf', 'manifest.json'].includes(name) || files.has(name)) invalid()
    files.set(name, new Uint8Array(buffer, dataStart, size))
    offset = dataEnd
  }
  if (files.size !== 3 || offset + 4 > buffer.byteLength || view.getUint32(offset, true) !== 0x02014b50) invalid()
  return files
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('')
}

export async function parseCvExportArchive(buffer: ArrayBuffer, expected: {
  templateId: string; draftVersion: number; format: CvExportFormat
}): Promise<CvExportArtifact> {
  const files = readStoredZip(buffer)
  const manifestBytes = files.get('manifest.json')
  if (!manifestBytes || manifestBytes.byteLength > 4096) invalid()
  let manifest: CvExportManifest
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes)) as CvExportManifest }
  catch { return invalid() }
  if (manifest.schemaVersion !== 1 || manifest.layout !== 'builtin' ||
      manifest.templateId !== expected.templateId || manifest.draftVersion !== expected.draftVersion ||
      manifest.format !== expected.format || manifest.previewFile !== 'preview.pdf' ||
      manifest.finalFile !== `CV-hoan-thien.${expected.format}` || !manifest.layoutVersion) invalid()
  const final = files.get(manifest.finalFile)
  const preview = files.get(manifest.previewFile)
  if (!final || !preview || preview.byteLength < 8 ||
      new TextDecoder().decode(preview.subarray(0, 5)) !== '%PDF-') invalid()
  if (expected.format === 'pdf' && !final.every((byte, index) => byte === preview[index])) invalid()
  if (await sha256(final) !== manifest.finalSha256 || await sha256(preview) !== manifest.previewSha256) invalid()
  return { archive: new Blob([buffer], { type: 'application/zip' }),
           final: new Blob([final], { type: expected.format === 'pdf' ? 'application/pdf' :
             'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
           preview: new Blob([preview], { type: 'application/pdf' }), manifest }
}
