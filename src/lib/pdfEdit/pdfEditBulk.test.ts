/**
 * A synthetic CV with the kind of edit set an AI review produces (over 20 field changes: skills
 * inserted mid-list, new bullets, rewritten bullets, repeated technology words in several
 * sections). Target from the v2 plan: at least 85% applied and no "same position" clashes.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { editOriginalPdf, type FontKind, type PdfEditDeps } from './index'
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

const JOBS = [
  { role: 'Data Engineer', company: 'Công ty Alpha', start: '01/2024', end: 'nay',
    bullets: ['Built Spark pipelines for sales data', 'Wrote SQL models for finance reports', 'Set up Airflow alerts for failed jobs'] },
  { role: 'Junior Data Engineer', company: 'Công ty Beta', start: '06/2022', end: '12/2023',
    bullets: ['Cleaned Python scripts for daily imports', 'Moved reports from Excel to SQL', 'Documented the data dictionary'] },
  { role: 'Data Intern', company: 'Công ty Gamma', start: '01/2022', end: '05/2022',
    bullets: ['Tested Python ETL jobs', 'Prepared weekly SQL dashboards'] },
]
const PROJECTS = [
  { name: 'Retail Forecast', tech: ['Python', 'Spark', 'Docker'], bullets: ['Forecasts weekly demand per store'] },
  { name: 'Log Monitor', tech: ['Python', 'Kafka', 'SQL'], bullets: ['Streams server logs into alerts'] },
]

async function cvPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const page = doc.addPage([595, 842])
  const R = await doc.embedFont(fontBytes('sans'), { subset: true })
  const B = await doc.embedFont(fontBytes('sans-bold'), { subset: true })
  const ink = rgb(0.1, 0.1, 0.1)
  let y = 800
  const t = (s: string, x: number, yy: number, bold = false, size = 9.5) => page.drawText(s, { x, y: yy, size, font: bold ? B : R, color: ink })
  const heading = (s: string) => { y -= 8; t(s, 45, y, true, 11); page.drawLine({ start: { x: 45, y: y - 3 }, end: { x: 550, y: y - 3 }, thickness: 0.7, color: ink }); y -= 17 }
  const labelled = (label: string, value: string) => { t(label, 45, y, true); t(value, 45 + B.widthOfTextAtSize(label, 9.5) + 3, y); y -= 13 }
  t('Phạm Quốc Anh', 45, y, true, 18); y -= 18
  t('Data Engineer', 45, y, false, 11); y -= 14
  t('anh@example.com · 0911 111 111 · Đà Nẵng', 45, y); y -= 14
  heading('SUMMARY')
  ;['Data Engineer with three years of experience building batch pipelines on Spark and', 'SQL models for reporting. Comfortable with Airflow, Docker and AWS.'].forEach(l => { t(l, 45, y); y -= 13 })
  heading('SKILLS')
  labelled('Technical:', 'Python, SQL, Spark, Airflow, Docker, AWS')
  labelled('Soft skills:', 'Teamwork, Communication')
  labelled('Languages:', 'English, Japanese')
  heading('EXPERIENCE')
  for (const j of JOBS) {
    t(`${j.role} – ${j.company}`, 45, y, true); t(`${j.start} – ${j.end}`, 480, y); y -= 13
    for (const b of j.bullets) { t('•', 51, y); t(b, 62, y); y -= 13 }
    y -= 4
  }
  heading('PROJECTS')
  for (const p of PROJECTS) {
    t(p.name, 45, y, true); y -= 13
    for (const b of p.bullets) { t('•', 51, y); t(b, 62, y); y -= 13 }
    labelled('Technologies:', p.tech.join(', '))
    y -= 4
  }
  heading('EDUCATION')
  t('Đại học Bách khoa Đà Nẵng – Công nghệ thông tin', 45, y); y -= 13
  return doc.save({ useObjectStreams: false })
}

const ORIGINAL: CvStructured = {
  ...emptyCv(),
  personal: { ...emptyCv().personal, fullName: 'Phạm Quốc Anh', title: 'Data Engineer', email: 'anh@example.com', phone: '0911 111 111', location: 'Đà Nẵng' },
  summary: 'Data Engineer with three years of experience building batch pipelines on Spark and SQL models for reporting. Comfortable with Airflow, Docker and AWS.',
  experience: JOBS.map(j => ({ role: j.role, company: j.company, start: j.start, end: j.end === 'nay' ? '' : j.end, current: j.end === 'nay', bullets: [...j.bullets] })),
  projects: PROJECTS.map(p => ({ name: p.name, role: '', tech: [...p.tech], bullets: [...p.bullets] })),
  education: [{ school: 'Đại học Bách khoa Đà Nẵng', degree: '', major: 'Công nghệ thông tin', start: '', end: '', gpa: '' }],
  skills: { technical: ['Python', 'SQL', 'Spark', 'Airflow', 'Docker', 'AWS'], soft: ['Teamwork', 'Communication'], languages: ['English', 'Japanese'] },
} as CvStructured

describe('editOriginalPdf on an AI-sized edit set', () => {
  it('applies at least 85% of over 20 field changes with no clashes', async () => {
    const next = structuredClone(ORIGINAL)
    next.personal.title = 'Data Engineer (Spark, Airflow, AWS)'
    next.summary = 'Data Engineer with three years of experience building batch and streaming pipelines on Spark and Kafka and SQL models for reporting. Comfortable with Airflow, Docker, Terraform and AWS.'
    next.skills.technical = ['Python', 'SQL', 'PySpark', 'Kafka', 'Airflow', 'dbt', 'Docker', 'AWS'] // replace, 2 inserts, 1 insert
    next.skills.soft = ['Teamwork', 'Communication', 'Mentoring']
    next.skills.languages = ['English (IELTS 7.0)', 'Japanese']
    const [a, b, c] = next.experience
    a.bullets = ['Built Spark and Kafka pipelines for sales data, cutting latency by 60%', 'Wrote dbt SQL models for finance reports',
      'Set up Airflow alerts and on-call runbooks for failed jobs', 'Migrated batch jobs to AWS EMR']
    b.bullets = ['Rewrote Python scripts for daily imports with tests', 'Moved reports from Excel to SQL views', 'Documented the data dictionary',
      'Trained two interns on SQL']
    c.bullets = ['Tested Python ETL jobs with pytest']
    next.projects[0].tech = ['Python', 'PySpark', 'Docker', 'MLflow']
    next.projects[0].bullets = ['Forecasts weekly demand per store with 92% accuracy', 'Serves forecasts through a FastAPI service']
    next.projects[1].tech = ['Python', 'Kafka', 'PostgreSQL']
    next.projects[1].bullets = ['Streams server logs into Slack alerts']

    const out = await editOriginalPdf(await cvPdf(), ORIGINAL, next, deps)
    const applied = out.reports.filter(r => r.reason === 'applied').length
    const failed = out.reports.filter(r => r.reason !== 'applied').map(r => `${r.kind}:${r.path} → ${r.reason}${r.detail ? ` (${r.detail})` : ''}`)
    expect(out.reports.length).toBeGreaterThanOrEqual(20)
    expect(failed.filter(f => f.includes('Trùng vị trí'))).toEqual([])
    expect(applied / out.reports.length, failed.join('\n')).toBeGreaterThanOrEqual(0.85)

    const { items } = await extractItems(deps.pdfjs, out.pdf!)
    const text = normText(buildLines(items).map(l => l.items.map(i => i.str).join(' ')).join(' '))
    for (const s of ['Technologies: Python, PySpark, Docker, MLflow', 'Technologies: Python, Kafka, PostgreSQL', 'Mentoring',
      'Migrated batch jobs to AWS EMR', 'Trained two interns on SQL', 'Serves forecasts through a FastAPI service']) {
      expect(text).toContain(s)
    }
    expect(text).not.toContain('Prepared weekly SQL dashboards')
    // A new bullet goes under its sibling, above the project's Technologies line.
    expect(text).toContain('with 92% accuracy • Serves forecasts through a FastAPI service Technologies: Python, PySpark')
    expect(text).toContain('Trained two interns on SQL Data Intern')
  })
})
