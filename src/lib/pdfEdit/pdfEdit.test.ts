import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  PDFArray, PDFDocument, PDFOperator, PDFNumber, StandardFonts, beginText, endText, moveText, rgb, setFontAndSize,
  type PDFFont, type PDFPage,
} from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { editOriginalPdf, fontKindFor, wrapText, type FontKind, type PdfEditDeps } from './index'
import { diffCv } from './diff'
import { extractItems, buildLines, buildStream, findAll, type PdfjsLike } from './textLayer'
import { normText } from './normalize'
import { emptyCv } from '../cvStructured'
import type { CvStructured } from '../../types/cvStructured'

const require = createRequire(import.meta.url)
const FONT_FILES: Record<FontKind, string> = {
  sans: '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf',
  'sans-bold': '@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf',
  serif: '@expo-google-fonts/noto-serif/400Regular/NotoSerif_400Regular.ttf',
  'serif-bold': '@expo-google-fonts/noto-serif/700Bold/NotoSerif_700Bold.ttf',
}
const fontBytes = (k: FontKind) => new Uint8Array(readFileSync(require.resolve(FONT_FILES[k])))

let deps: PdfEditDeps
beforeAll(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  deps = { pdfjs: pdfjs as unknown as PdfjsLike, loadFont: async k => fontBytes(k) }
})

/** Synthetic CV PDF: coloured sidebar, Vietnamese text, multi-line summary (T*), bullets, a right-aligned date and a TJ line. */
async function fixture(opts: { formXObject?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const page = doc.addPage([595, 842])
  const regular = await doc.embedFont(fontBytes('sans'), { subset: true })
  const bold = await doc.embedFont(fontBytes('sans-bold'), { subset: true })
  const helv = await doc.embedFont(StandardFonts.Helvetica)
  page.drawRectangle({ x: 0, y: 0, width: 190, height: 842, color: rgb(0.1, 0.2, 0.45) })
  const white = rgb(1, 1, 1)
  const ink = rgb(0.15, 0.15, 0.2)
  page.drawText('KỸ NĂNG', { x: 24, y: 700, size: 11, font: bold, color: white })
  page.drawText('Python', { x: 24, y: 682, size: 10, font: regular, color: white })
  page.drawText('PostgreSQL', { x: 24, y: 666, size: 10, font: regular, color: white })
  page.drawText('Docker', { x: 24, y: 650, size: 10, font: regular, color: white })

  const main = async (target: PDFPage, f: { regular: PDFFont; bold: PDFFont; helv: PDFFont }) => {
    target.drawText('Nguyễn Văn A', { x: 210, y: 780, size: 22, font: f.bold, color: ink })
    target.drawText('TÓM TẮT', { x: 210, y: 740, size: 11, font: f.bold, color: ink })
    target.drawText('Lập trình viên backend hai năm kinh nghiệm với Python và FastAPI,\nquan tâm tới hiệu năng hệ thống, chất lượng mã nguồn và trải nghiệm\nngười dùng cuối.', {
      x: 210, y: 722, size: 10, font: f.regular, color: ink, lineHeight: 14,
    })
    target.drawText('KINH NGHIỆM', { x: 210, y: 660, size: 11, font: f.bold, color: ink })
    target.drawText('Backend Developer – Công ty ABC', { x: 210, y: 642, size: 10, font: f.bold, color: ink })
    target.drawText('01/2023 – nay', { x: 500, y: 642, size: 10, font: f.regular, color: ink })
    const bullets = ['Xây dựng REST API cho hệ thống đặt hàng', 'Tối ưu truy vấn PostgreSQL', 'Viết tài liệu nội bộ']
    bullets.forEach((b, i) => {
      target.drawText('•', { x: 212, y: 624 - i * 16, size: 10, font: f.regular, color: ink })
      target.drawText(b, { x: 224, y: 624 - i * 16, size: 10, font: f.regular, color: ink })
    })
    target.drawText('HỌC VẤN', { x: 210, y: 560, size: 11, font: f.bold, color: ink })
    target.drawText('Đại học Bách Khoa', { x: 210, y: 542, size: 10, font: f.regular, color: ink })
    // Standard font without /Widths (Helvetica metrics path).
    target.drawText('English: IELTS 7.0', { x: 210, y: 520, size: 10, font: f.helv, color: ink })
    // TJ with kerning adjustments.
    const name = target.node.newFontDictionary('FTJ', f.regular.ref)
    const parts = PDFArray.withContext(doc.context)
    parts.push(f.regular.encodeText('Chứng chỉ '))
    parts.push(PDFNumber.of(-40))
    parts.push(f.regular.encodeText('AWS Cloud Practitioner'))
    target.pushOperators(beginText(), setFontAndSize(name, 10), moveText(210, 500), PDFOperator.of('TJ' as never, [parts]), endText())
  }

  if (opts.formXObject) {
    const inner = await PDFDocument.create()
    inner.registerFontkit(fontkit)
    const innerPage = inner.addPage([595, 842])
    await main(innerPage, {
      regular: await inner.embedFont(fontBytes('sans'), { subset: true }),
      bold: await inner.embedFont(fontBytes('sans-bold'), { subset: true }),
      helv: await inner.embedFont(StandardFonts.Helvetica),
    })
    const innerBytes = await inner.save()
    const [embedded] = await doc.embedPdf(innerBytes, [0])
    page.drawPage(embedded, { x: 0, y: 0 })
  } else {
    await main(page, { regular, bold, helv })
  }
  return doc.save({ useObjectStreams: false })
}

const ORIGINAL: CvStructured = {
  ...emptyCv(),
  personal: { ...emptyCv().personal, fullName: 'Nguyễn Văn A' },
  summary: 'Lập trình viên backend hai năm kinh nghiệm với Python và FastAPI, quan tâm tới hiệu năng hệ thống, chất lượng mã nguồn và trải nghiệm người dùng cuối.',
  experience: [{
    company: 'Công ty ABC', role: 'Backend Developer', start: '01/2023', end: '', current: true,
    bullets: ['Xây dựng REST API cho hệ thống đặt hàng', 'Tối ưu truy vấn PostgreSQL', 'Viết tài liệu nội bộ'],
  }],
  education: [{ school: 'Đại học Bách Khoa', degree: '', major: '', start: '', end: '', gpa: '' }],
  skills: { technical: ['Python', 'PostgreSQL', 'Docker'], soft: [], languages: ['English: IELTS 7.0'] },
  certifications: [{ name: 'AWS Cloud Practitioner', issuer: '', year: '' }],
}

const edit = (fn: (cv: CvStructured) => void) => { const cv = structuredClone(ORIGINAL); fn(cv); return cv }

async function pageText(pdf: Uint8Array) {
  const { items } = await extractItems(deps.pdfjs, pdf)
  return normText(buildLines(items).map(l => l.items.map(i => i.str).join(' ')).join(' '))
}

describe('diffCv', () => {
  it('lists replaced, deleted and added leaves only', () => {
    const next = edit(cv => {
      cv.experience[0].bullets = ['Thiết kế REST API', 'Tối ưu truy vấn PostgreSQL', '', 'Mới']
      cv.personal.title = 'Kỹ sư'
    })
    const reps = diffCv(ORIGINAL, next)
    expect(reps.map(r => [r.path, r.kind])).toEqual([
      ['personal.title', 'add'],
      ['experience[0].bullets[0]', 'replace'],
      ['experience[0].bullets[2]', 'delete'],
      ['experience[0].bullets[3]', 'add'],
    ])
  })
})

describe('text layer', () => {
  it('finds whole words only and falls back to a spaceless match', async () => {
    const { items } = await extractItems(deps.pdfjs, await fixture())
    const stream = buildStream(buildLines(items))
    expect(findAll(stream, 'Python')).toHaveLength(2) // sidebar + summary
    expect(findAll(stream, 'Postgre')).toHaveLength(0)
    expect(findAll(stream, normText('Lập trình viên backend hai năm kinh nghiệm với Python'))).toHaveLength(1)
    expect(findAll(stream, 'CôngtyABC')).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('picks a matching font family and wraps text into slots', () => {
    expect(fontKindFor('ABCDEF+Roboto-Bold')).toBe('sans-bold')
    expect(fontKindFor('TimesNewRomanPSMT')).toBe('serif')
    expect(fontKindFor('NotoSerif-Regular')).toBe('serif')
    expect(fontKindFor('NotoSans-Regular')).toBe('sans')
    const measure = (s: string) => s.length
    expect(wrapText('aa bb cc', [5, 5], measure)).toEqual(['aa bb', 'cc'])
    expect(wrapText('aaaaaa', [5], measure)).toBeNull()
    expect(wrapText('aa bb cc dd', [5], measure)).toBeNull()
  })
})

describe('editOriginalPdf', () => {
  it('replaces changed text in place and keeps everything else', async () => {
    const pdf = await fixture()
    const next = edit(cv => {
      cv.experience[0].bullets[0] = 'Thiết kế và xây dựng REST API FastAPI cho hệ thống đặt hàng'
      cv.experience[0].company = 'Công ty XYZ'
      cv.experience[0].bullets[2] = ''
      cv.summary = 'Kỹ sư backend hai năm kinh nghiệm với Python, FastAPI và Docker, tập trung vào hiệu năng.'
      cv.certifications[0].name = 'AWS Solutions Architect'
      cv.skills.languages[0] = 'English: IELTS 7.5'
    })
    const out = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    expect(out.status).toBe('ok')
    const reasons = Object.fromEntries(out.reports.map(r => [r.path, r.reason]))
    expect(reasons).toEqual({
      summary: 'applied',
      'experience[0].company': 'applied',
      'experience[0].bullets[0]': 'applied',
      'experience[0].bullets[2]': 'applied',
      'skills.languages[0]': 'applied',
      'certifications[0].name': 'applied',
    })
    const text = await pageText(out.pdf!)
    for (const s of ['Thiết kế và xây dựng REST API FastAPI cho hệ thống', 'Backend Developer - Công ty XYZ', 'tập trung vào hiệu năng',
      'AWS Solutions Architect', 'Chứng chỉ', 'IELTS 7.5', '01/2023 - nay', 'Tối ưu truy vấn PostgreSQL', 'Nguyễn Văn A', 'KỸ NĂNG']) {
      expect(text).toContain(s)
    }
    for (const s of ['Công ty ABC', 'Viết tài liệu nội bộ', 'quan tâm tới', 'Cloud Practitioner', 'IELTS 7.0']) expect(text).not.toContain(s)
    expect(out.atsText).toContain('Công ty XYZ')
  })

  it('reports additions, missing text, ambiguity and text that does not fit, without changing the file', async () => {
    const pdf = await fixture()
    const next = edit(cv => {
      cv.experience[0].bullets.push('Bullet mới hoàn toàn')
      cv.skills.technical[0] = 'Python 3' // "Python" appears twice on the page
      cv.education[0].degree = 'Kỹ sư'
      cv.experience[0].bullets[1] = 'Tối ưu truy vấn PostgreSQL '.repeat(12)
    })
    next.summary = ORIGINAL.summary
    const out = await editOriginalPdf(pdf, { ...ORIGINAL, personal: { ...ORIGINAL.personal, title: 'Không có trong PDF' } }, { ...next, personal: { ...next.personal, title: 'Khác' } }, deps)
    const reasons = Object.fromEntries(out.reports.map(r => [r.path, r.reason]))
    expect(reasons['experience[0].bullets[3]']).toBe('unsupported')
    expect(reasons['skills.technical[0]']).toBe('ambiguous')
    expect(reasons['education[0].degree']).toBe('unsupported')
    expect(reasons['experience[0].bullets[1]']).toBe('unfit')
    expect(reasons['personal.title']).toBe('not-found')
    expect(out.reports.some(r => r.reason === 'applied')).toBe(false)
    expect(out.pdf).toBeUndefined()
  })

  it('edits text drawn inside a Form XObject', async () => {
    const pdf = await fixture({ formXObject: true })
    const next = edit(cv => { cv.experience[0].bullets[1] = 'Tối ưu truy vấn PostgreSQL, giảm 40% thời gian' })
    const out = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    expect(out.reports.map(r => r.reason)).toEqual(['applied'])
    const text = await pageText(out.pdf!)
    expect(text).toContain('giảm 40% thời gian')
    expect(text).toContain('Xây dựng REST API cho hệ thống đặt hàng')
  })

  it('returns nothing when the CV is unchanged and refuses image-only PDFs', async () => {
    expect((await editOriginalPdf(await fixture(), ORIGINAL, ORIGINAL, deps)).status).toBe('nothing')
    const blank = await PDFDocument.create()
    blank.addPage()
    const out = await editOriginalPdf(await blank.save(), ORIGINAL, edit(cv => { cv.summary = 'x' }), deps)
    expect(out).toMatchObject({ status: 'failed', error: 'scanned' })
  })

  it('refuses a PDF that is not the analysed CV', async () => {
    const other: CvStructured = {
      ...emptyCv(),
      personal: { ...emptyCv().personal, fullName: 'Trần Thị B' },
      summary: 'Chuyên viên marketing nội dung với năm năm kinh nghiệm thương mại điện tử và quảng cáo số.',
      skills: { technical: ['SEO', 'Google Ads', 'Canva'], soft: ['Thuyết trình'], languages: [] },
    }
    const out = await editOriginalPdf(await fixture(), other, { ...other, summary: 'Khác hẳn' }, deps)
    expect(out.status).toBe('failed')
    expect(out.error).toBe('different-file')
    expect(out.similarity).toBeLessThan(0.6)
  })
})
