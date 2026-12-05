import { describe, expect, it } from 'vitest'
import { canDownloadCvExport, parseCvExportArchive } from './cvExportArchive'

const encoder = new TextEncoder()

async function digest(data: Uint8Array<ArrayBuffer>) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
    .map(n => n.toString(16).padStart(2, '0')).join('')
}

function storedZip(files: Record<string, Uint8Array<ArrayBuffer>>): ArrayBuffer {
  const size = Object.entries(files).reduce((n, [name, data]) => n + 30 + encoder.encode(name).length + data.length, 0)
  const buffer = new ArrayBuffer(size + 4)
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  let offset = 0
  for (const [name, data] of Object.entries(files)) {
    const nameBytes = encoder.encode(name)
    view.setUint32(offset, 0x04034b50, true)
    view.setUint16(offset + 8, 0, true)
    view.setUint32(offset + 18, data.length, true)
    view.setUint16(offset + 26, nameBytes.length, true)
    bytes.set(nameBytes, offset + 30)
    bytes.set(data, offset + 30 + nameBytes.length)
    offset += 30 + nameBytes.length + data.length
  }
  view.setUint32(offset, 0x02014b50, true)
  return buffer
}

async function fixture() {
  const final = encoder.encode('PK\x03\x04synthetic DOCX')
  const preview = encoder.encode('%PDF-1.4\nsynthetic preview\n%%EOF')
  const manifest = {
    schemaVersion: 1, layout: 'builtin', layoutVersion: 'builtin-1',
    templateId: 'ats-classic', draftVersion: 2, format: 'docx',
    finalFile: 'CV-hoan-thien.docx', previewFile: 'preview.pdf',
    finalSha256: await digest(final), previewSha256: await digest(preview),
  }
  return { final, preview, manifest }
}

describe('CV export archive', () => {
  it('keeps the PDF preview and final file from one validated archive', async () => {
    const { final, preview, manifest } = await fixture()
    const buffer = storedZip({ 'CV-hoan-thien.docx': final, 'preview.pdf': preview,
      'manifest.json': encoder.encode(JSON.stringify(manifest)) })
    const parsed = await parseCvExportArchive(buffer, { templateId: 'ats-classic', draftVersion: 2, format: 'docx' })
    expect(await parsed.preview.text()).toBe(new TextDecoder().decode(preview))
    expect(parsed.manifest.finalSha256).toBe(manifest.finalSha256)
    expect(await parsed.final.text()).toBe(new TextDecoder().decode(final))
    expect(parsed.archive.size).toBe(buffer.byteLength)
  })

  it('rejects stale or modified preview archives', async () => {
    const { final, preview, manifest } = await fixture()
    const buffer = storedZip({ 'CV-hoan-thien.docx': final, 'preview.pdf': preview,
      'manifest.json': encoder.encode(JSON.stringify(manifest)) })
    await expect(parseCvExportArchive(buffer, { templateId: 'ats-classic', draftVersion: 3, format: 'docx' }))
      .rejects.toThrow('INVALID_CV_EXPORT')
    const damaged = storedZip({ 'CV-hoan-thien.docx': final, 'preview.pdf': encoder.encode('%PDF-corrupted'),
      'manifest.json': encoder.encode(JSON.stringify(manifest)) })
    await expect(parseCvExportArchive(damaged, { templateId: 'ats-classic', draftVersion: 2, format: 'docx' }))
      .rejects.toThrow('INVALID_CV_EXPORT')
  })

  it('requires the same saved version, format and an explicit preview acknowledgement', async () => {
    const { final, preview, manifest } = await fixture()
    const artifact = await parseCvExportArchive(storedZip({ 'CV-hoan-thien.docx': final,
      'preview.pdf': preview, 'manifest.json': encoder.encode(JSON.stringify(manifest)) }),
    { templateId: 'ats-classic', draftVersion: 2, format: 'docx' })
    expect(canDownloadCvExport(artifact, false, false, false, 'ats-classic', 2, 'docx')).toBe(false)
    expect(canDownloadCvExport(artifact, true, true, false, 'ats-classic', 2, 'docx')).toBe(false)
    expect(canDownloadCvExport(artifact, true, false, true, 'ats-classic', 2, 'docx')).toBe(false)
    expect(canDownloadCvExport(artifact, true, false, false, 'ats-classic', 3, 'docx')).toBe(false)
    expect(canDownloadCvExport(artifact, true, false, false, 'modern', 2, 'docx')).toBe(false)
    expect(canDownloadCvExport(artifact, true, false, false, 'ats-classic', 2, 'pdf')).toBe(false)
    expect(canDownloadCvExport(artifact, true, false, false, 'ats-classic', 2, 'docx')).toBe(true)
  })
})
