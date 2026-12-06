/** Second synthetic fixture shaped like a Word-exported CV: repeated words, "Label: a, b, c" lines, fuzzy summary. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { editOriginalPdf, type FontKind, type PdfEditDeps } from './index'
import { alignLists, diffCv } from './diff'
import { extractItems, buildLines, type PdfjsLike } from './textLayer'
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

async function wordLike(): Promise<Uint8Array> {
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
    expect(text).toContain('Exchange semester hosted by FPT University')
  })
})
