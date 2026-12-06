/** Second synthetic fixture shaped like a Word-exported CV: repeated words, "Label: a, b, c" lines, fuzzy summary. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString, decodePDFRawStream, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { editOriginalPdf, type FontKind, type PdfEditDeps } from './index'
import { alignLists, diffCv } from './diff'
import { extractItems, buildLines, type PdfjsLike } from './textLayer'
import { normText } from './normalize'
import { FONT_FILES } from './fontFiles'
import { emptyCv } from '../cvStructured'
import type { CvStructured } from '../../types/cvStructured'

const require = createRequire(import.meta.url)
const fontBytes = (k: FontKind) => new Uint8Array(readFileSync(require.resolve(FONT_FILES[k])))

let deps: PdfEditDeps
beforeAll(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  deps = { pdfjs: pdfjs as unknown as PdfjsLike, loadFont: async k => fontBytes(k) }
})

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

async function wordLike(opts: { fill?: boolean; extras?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const page = doc.addPage([595, 842])
  const R = await doc.embedFont(fontBytes('sans'), { subset: true })
  const B = await doc.embedFont(fontBytes('sans-bold'), { subset: true })
  const ink = rgb(0.1, 0.1, 0.1)
  const t = (s: string, x: number, y: number, bold = false, size = 10) => page.drawText(s, { x, y, size, font: bold ? B : R, color: ink })
  const heading = (s: string, y: number) => { t(s, 50, y, true, 12); page.drawLine({ start: { x: 50, y: y - 4 }, end: { x: 545, y: y - 4 }, thickness: 0.8, color: ink }) }
  const labelled = (label: string, value: string, x: number, y: number) => {
    t(label, x, y, true)
    t(value, x + B.widthOfTextAtSize(label, 10) + 3, y)
  }
  t('Trần Minh Khoa', 50, 790, true, 20)
  t('Data Engineer', 50, 770, false, 12)
  t('khoa@example.com · 0900 000 000 · Hà Nội', 50, 754)
  heading('SUMMARY', 725)
  t('Detail-oriented Data Engineer with hands-on experience in building scalable data pipelines, multi-', 50, 705)
  t('agent applications and distributed processing with Spark. Strong communication, documentation', 50, 691)
  t('and problem-solving ability.', 50, 677)
  heading('SKILLS', 650)
  labelled('Languages & Tools:', 'Python, SQL, Spark, Docker, Airflow', 50, 630)
  heading('EXPERIENCE', 600)
  t('Data Engineer – Công ty ABC', 50, 580, true)
  t('06/2024 – nay', 480, 580)
  ;['Built batch pipelines on Spark for order data', 'Maintained Airflow DAGs and alerts'].forEach((b, i) => {
    t('•', 56, 564 - i * 15)
    t(b, 68, 564 - i * 15)
  })
  labelled('Technologies:', 'Python, Spark, AWS', 50, 532)
  heading('PROJECTS', 502)
  t('AI CV Scorer', 50, 482, true)
  t('•', 56, 466)
  t('Parses resumes and scores them against job descriptions', 68, 466)
  labelled('Technologies:', 'Python, FastAPI, Docker', 50, 450)
  heading('EDUCATION', 420)
  t('FPT University – Software Engineering', 50, 400)
  t('Exchange semester hosted by FPT University', 50, 385)
  if (opts.extras) {
    // An icon image next to the project and a link over its name.
    page.drawImage(await doc.embedPng(Uint8Array.from(atob(PIXEL), c => c.charCodeAt(0))), { x: 530, y: 480, width: 12, height: 12 })
    const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 478, 120, 494], Border: [0, 0, 0],
      A: { S: 'URI', URI: PDFString.of('https://example.com') } }))
    page.node.set(PDFName.of('Annots'), doc.context.obj([link]))
  }
  if (opts.fill) for (let y = 360; y >= 40; y -= 14) t(`Filler line ${y}`, 50, y)
  return doc.save({ useObjectStreams: false })
}

const ORIGINAL: CvStructured = {
  ...emptyCv(),
  personal: { ...emptyCv().personal, fullName: 'Trần Minh Khoa', title: 'Data Engineer', email: 'khoa@example.com', phone: '0900 000 000', location: 'Hà Nội' },
  // As an AI parser would return it: "in" is missing, so only a fuzzy match finds it.
  summary: 'Detail-oriented Data Engineer with hands-on experience building scalable data pipelines, multi-agent applications and distributed processing with Spark. Strong communication, documentation and problem-solving ability.',
  experience: [{ company: 'Công ty ABC', role: 'Data Engineer', start: '06/2024', end: '', current: true,
    bullets: ['Built batch pipelines on Spark for order data', 'Maintained Airflow DAGs and alerts'] }],
  projects: [{ name: 'AI CV Scorer', role: '', tech: ['Python', 'FastAPI', 'Docker'], bullets: ['Parses resumes and scores them against job descriptions'] }],
  education: [{ school: 'FPT University', degree: '', major: '', start: '', end: '', gpa: '' }],
  skills: { technical: ['Python', 'SQL', 'Spark', 'Docker', 'Airflow'], soft: [], languages: [] },
} as CvStructured

const edit = (fn: (cv: CvStructured) => void) => { const cv = structuredClone(ORIGINAL); fn(cv); return cv }
const pageText = async (pdf: Uint8Array) => {
  const { items } = await extractItems(deps.pdfjs, pdf)
  return normText(buildLines(items).map(l => l.items.map(i => i.str).join(' ')).join(' '))
}
const reasons = (reports: Array<{ path: string; kind: string; reason: string }>) =>
  Object.fromEntries(reports.map(r => [`${r.kind}:${r.path}`, r.reason]))

describe('alignLists / diffCv on lists', () => {
  it('finds a middle insertion instead of shifting every later item', () => {
    expect(alignLists(['a', 'b', 'c'], ['a', 'x', 'b', 'c']).map(o => o.op)).toEqual(['keep', 'insert', 'keep', 'keep'])
    expect(alignLists(['a', 'b', 'c'], ['a', 'c']).map(o => o.op)).toEqual(['keep', 'delete', 'keep'])
    expect(alignLists(['a b c', 'd'], ['a b c x', 'd']).map(o => o.op)).toEqual(['replace', 'keep'])
    const reps = diffCv(ORIGINAL, edit(cv => { cv.skills.technical.splice(2, 0, 'Kubernetes') }))
    expect(reps).toEqual([{ path: 'skills.technical[2]', kind: 'add', old: '', next: 'Kubernetes', list: 'skills.technical',
      after: 'skills.technical[1]', before: 'skills.technical[2]' }])
  })
})

describe('editOriginalPdf on a Word-like CV', () => {
  it('places repeated words by section, edits inline lists and finds a slightly different summary', async () => {
    const next = edit(cv => {
      cv.personal.title = 'Data Engineer / Machine Learning Engineer'
      cv.skills.technical = ['Python', 'SQL', 'Kubernetes', 'Spark', 'Airflow'] // insert + delete Docker
      cv.projects[0].tech[2] = 'Kubernetes'
      cv.experience[0].bullets[0] = 'Built batch and streaming pipelines on Spark for order data'
      cv.summary = 'Detail-oriented Data Engineer with hands-on experience in building scalable data pipelines and multi-agent applications on Spark and Databricks. Strong communication and problem-solving ability.'
    })
    const out = await editOriginalPdf(await wordLike(), ORIGINAL, next, deps)
    expect(out.status).toBe('ok')
    expect(reasons(out.reports)).toEqual({
      'replace:personal.title': 'applied',
      'replace:summary': 'applied',
      'replace:experience[0].bullets[0]': 'applied',
      'replace:projects[0].tech[2]': 'applied',
      'add:skills.technical[2]': 'applied',
      'delete:skills.technical[3]': 'applied',
    })
    expect(out.reports.find(r => r.path === 'summary')?.fuzzy).toBe(true)
    const text = await pageText(out.pdf!)
    for (const s of ['Data Engineer / Machine Learning Engineer', 'Languages & Tools: Python, SQL, Kubernetes, Spark, Airflow',
      'Technologies: Python, FastAPI, Kubernetes', 'Technologies: Python, Spark, AWS', 'Data Engineer - Công ty ABC',
      'on Spark and Databricks', 'batch and streaming pipelines']) expect(text).toContain(s)
    expect(text).not.toContain('Spark, Docker')
    expect(text).not.toContain('distributed processing')
  })

  it('reports a truly ambiguous value with candidates and applies the location the user picks', async () => {
    const pdf = await wordLike()
    const next = edit(cv => { cv.education[0].school = 'FPT University HCMC' })
    const first = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    const rep = first.reports.find(r => r.path === 'education[0].school')!
    expect(rep.reason).toBe('ambiguous')
    expect(rep.candidates).toHaveLength(2)
    expect(rep.candidates![0].context).toContain('Software Engineering')
    const second = await editOriginalPdf(pdf, ORIGINAL, next, deps, { picks: { 'education[0].school': rep.candidates![0].s } })
    expect(second.reports.map(r => r.reason)).toEqual(['applied'])
    const text = await pageText(second.pdf!)
    expect(text).toContain('FPT University HCMC - Software Engineering')
    // The redrawn rest of the line keeps its original characters (the en dash, not a hyphen).
    const { items } = await extractItems(deps.pdfjs, second.pdf!)
    expect(items.map(i => i.str).join(' ')).toContain('HCMC – Software Engineering')
    expect(rep.candidates![0].match).toBe('FPT University')
    expect(rep.candidates![0].box?.page).toBe(0)
    expect(text).toContain('Exchange semester hosted by FPT University')
  })

  it("draws with the PDF's own font when every glyph is already there", async () => {
    const fontNames = async (pdf: Uint8Array) => {
      const doc = await PDFDocument.load(pdf)
      return doc.context.enumerateIndirectObjects()
        .filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type'))?.toString() === '/Font' && o.get(PDFName.of('Subtype'))?.toString() !== '/CIDFontType2')
        .map(([, o]) => (o as PDFDict).get(PDFName.of('BaseFont'))?.toString())
    }
    const pdf = await wordLike()
    // Only letters already on the page: the subset font can draw it.
    const out = await editOriginalPdf(pdf, ORIGINAL, edit(cv => { cv.experience[0].bullets[1] = 'Maintained Airflow DAGs' }), deps)
    expect(out.reports.map(r => r.reason)).toEqual(['applied'])
    expect((await fontNames(out.pdf!)).sort()).toEqual((await fontNames(pdf)).sort())
    expect(await pageText(out.pdf!)).toContain('• Maintained Airflow DAGs Technologies')
    // A letter the subset lacks ("Z") needs a substitute font.
    const out2 = await editOriginalPdf(pdf, ORIGINAL, edit(cv => { cv.experience[0].bullets[1] = 'Maintained Airflow DAGs and Zabbix alerts' }), deps)
    expect(out2.reports.map(r => r.reason)).toEqual(['applied'])
    expect((await fontNames(out2.pdf!)).length).toBe((await fontNames(pdf)).length + 1)
  })
})

const yOf = async (pdf: Uint8Array, str: string) => {
  const { items } = await extractItems(deps.pdfjs, pdf)
  const it = items.find(i => i.str.includes(str))
  if (!it) throw new Error('missing ' + str)
  return it.y
}
const linkRect = async (pdf: Uint8Array) => {
  const doc = await PDFDocument.load(pdf)
  const annots = doc.getPage(0).node.Annots() as PDFArray
  const rect = (annots.lookup(0) as PDFDict).lookup(PDFName.of('Rect')) as PDFArray
  return [0, 1, 2, 3].map(i => (rect.lookup(i) as PDFNumber).asNumber())
}

describe('editOriginalPdf: new lines push the content below down', () => {
  it('inserts a bullet after its sibling and moves the rest of the column, rules, images and links included', async () => {
    const pdf = await wordLike({ extras: true })
    const next = edit(cv => { cv.experience[0].bullets.push('Monitored data quality with Great Expectations') })
    const out = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    expect(reasons(out.reports)).toEqual({ 'add:experience[0].bullets[2]': 'applied' })
    const text = await pageText(out.pdf!)
    expect(text).toContain('• Maintained Airflow DAGs and alerts • Monitored data quality with Great Expectations Technologies: Python, Spark, AWS PROJECTS')
    const box = out.reports[0].boxes![0]
    expect(box.page).toBe(0)
    expect(box.y0).toBeLessThan(534)
    expect(box.y1).toBeGreaterThan(534)
    expect(box.x0).toBeLessThanOrEqual(56)
    const dy = (await yOf(pdf, 'PROJECTS')) - (await yOf(out.pdf!, 'PROJECTS'))
    expect(dy).toBeGreaterThan(10)
    expect(dy).toBeLessThan(20)
    expect((await yOf(pdf, 'Exchange semester')) - (await yOf(out.pdf!, 'Exchange semester'))).toBeCloseTo(dy, 1)
    // Content above the insertion stays put.
    expect(await yOf(out.pdf!, 'Maintained Airflow')).toBeCloseTo(await yOf(pdf, 'Maintained Airflow'), 1)
    const [, y0] = await linkRect(out.pdf!)
    expect(478 - y0).toBeCloseTo(dy, 1)
    // The image moved with the column: it is wrapped in a compensating transform.
    const doc = await PDFDocument.load(out.pdf!)
    const streams = doc.getPage(0).node.Contents()
    const raw = (streams instanceof PDFArray ? streams.asArray().map(r => doc.context.lookup(r)) : [streams])
      .map(st => new TextDecoder('latin1').decode(decodePDFRawStream(st as PDFRawStream).decode())).join(' ')
    // 12x12 image: 15pt in page space is 1.25 image units.
    expect(raw).toMatch(/q 1 0 0 1 0 -1\.2\d* cm \/Image-\d+ Do Q/)
  })

  it('pulls the content up when a whole bullet line is deleted', async () => {
    const pdf = await wordLike()
    const next = edit(cv => { cv.experience[0].bullets.splice(1, 1) })
    const out = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    expect(reasons(out.reports)).toEqual({ 'delete:experience[0].bullets[1]': 'applied' })
    const text = await pageText(out.pdf!)
    expect(text).not.toContain('Maintained Airflow')
    expect(text).toContain('order data Technologies: Python, Spark, AWS PROJECTS')
    expect((await yOf(out.pdf!, 'PROJECTS')) - (await yOf(pdf, 'PROJECTS'))).toBeCloseTo(15, 0)
  })

  it('refuses to push when the bottom of the page is full, and keeps the file unchanged', async () => {
    const pdf = await wordLike({ fill: true })
    const next = edit(cv => { cv.experience[0].bullets.push('Monitored data quality with Great Expectations') })
    const out = await editOriginalPdf(pdf, ORIGINAL, next, deps)
    const rep = out.reports[0]
    expect(rep.reason).toBe('unfit')
    expect(rep.detail).toContain('Không đủ chỗ trống ở cuối trang')
    expect(out.pdf).toBeUndefined()
  })
})
