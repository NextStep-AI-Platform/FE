/** styleExtract on synthetic CVs: a filled sidebar, a plain two-column page, a centered serif one. */
import { beforeAll, describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { extractStyle } from './styleExtract'
import type { PdfjsLike } from './textLayer'
import { originalMatchTemplate } from '../../data/cvTemplates'

let pdfjs: PdfjsLike
beforeAll(async () => {
  pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsLike
})

async function make(kind: 'sidebar' | 'columns' | 'serif'): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(kind === 'serif' ? StandardFonts.TimesRoman : StandardFonts.Helvetica)
  const bold = await doc.embedFont(kind === 'serif' ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold)
  const teal = rgb(0.05, 0.45, 0.5)
  const ink = rgb(0.15, 0.15, 0.15)
  const t = (s: string, x: number, y: number, o: { b?: boolean; size?: number; color?: ReturnType<typeof rgb> } = {}) =>
    page.drawText(s, { x, y, size: o.size ?? 10, font: o.b ? bold : font, color: o.color ?? ink })
  const body = (x: number, y: number, n: number, w = 30) => {
    for (let i = 0; i < n; i++) t('Lorem ipsum dolor sit amet consectetur'.slice(0, w), x, y - i * 14)
  }
  if (kind === 'sidebar') {
    page.drawRectangle({ x: 0, y: 0, width: 190, height: 842, color: rgb(0.12, 0.2, 0.35) })
    t('SKILLS', 20, 600, { b: true, color: rgb(1, 1, 1) })
    body(20, 580, 8, 20)
    t('EDUCATION', 20, 430, { b: true, color: rgb(1, 1, 1) })
    t('Nguyen Van A', 215, 780, { b: true, size: 22 })
    t('SUMMARY', 215, 720, { b: true, color: teal })
    body(215, 700, 4)
    t('EXPERIENCE', 215, 620, { b: true, color: teal })
    body(215, 600, 10)
    t('PROJECTS', 215, 430, { b: true, color: teal })
    body(215, 410, 5)
  } else if (kind === 'columns') {
    t('Tran Thi B', 40, 790, { b: true, size: 22 })
    t('EXPERIENCE', 40, 700, { b: true })
    body(40, 680, 14)
    t('SKILLS', 380, 700, { b: true })
    body(380, 680, 10, 22)
    t('EDUCATION', 40, 450, { b: true })
    body(40, 430, 4)
  } else {
    const name = 'Le Van C'
    t(name, (595 - bold.widthOfTextAtSize(name, 24)) / 2, 790, { b: true, size: 24 })
    t('EDUCATION', 50, 720, { b: true })
    body(50, 700, 3)
    t('EXPERIENCE', 50, 640, { b: true })
    body(50, 620, 10)
    t('SKILLS', 50, 460, { b: true })
    body(50, 440, 2)
  }
  return doc.save({ useObjectStreams: false })
}

describe('extractStyle', () => {
  it('finds a filled left sidebar, its color, the heading accent and the section order', async () => {
    const s = await extractStyle(await make('sidebar'), pdfjs)
    expect(s.layout).toBe('two-column')
    expect(s.sidebarPosition).toBe('left')
    expect(s.sidebarStyle).toBe('filled')
    expect(s.sidebarWidth).toBeCloseTo(190 / 595, 2)
    expect(s.sidebarColor).toBe('#1f3359')
    expect(s.accent).toBe('#0d7380')
    expect(s.font).toBe('sans')
    // Headings in reading order; the template moves skills and education to the sidebar itself.
    expect(s.sectionOrder).toEqual(['summary', 'experience', 'skills', 'education', 'projects'])
    const tpl = originalMatchTemplate(s)
    expect(tpl.colors).toEqual({ accent: '#1f3359', tint: expect.any(String) })
    expect(tpl.sidebarStyle).toBe('filled')
    expect(tpl.sidebarWidth).toBeCloseTo(0.32, 2)
    expect(tpl.sectionOrder.slice(0, 5)).toEqual(['summary', 'experience', 'skills', 'education', 'projects'])
    expect(tpl.sectionOrder).toContain('awards')
  })

  it('finds a plain right column from the gutter between text blocks', async () => {
    const s = await extractStyle(await make('columns'), pdfjs)
    expect(s.layout).toBe('two-column')
    expect(s.sidebarPosition).toBe('right')
    expect(s.sidebarStyle).toBe('plain')
    expect(s.sidebarWidth).toBeGreaterThan(0.3)
    expect(s.sidebarWidth).toBeLessThan(0.45)
    expect(s.accent).toBe('#1e3a5f')
  })

  it('reads a single-column serif CV with a centered name', async () => {
    const s = await extractStyle(await make('serif'), pdfjs)
    expect(s.layout).toBe('single')
    expect(s.font).toBe('serif')
    expect(s.headerAlign).toBe('center')
    expect(s.bodySize).toBe(10)
    expect(s.sectionOrder).toEqual(['education', 'experience', 'skills'])
    const tpl = originalMatchTemplate(s)
    expect(tpl.layout).toBe('single')
    expect(tpl.headerStyle).toBe('center')
    expect(tpl.font).toBe('serif')
  })
})
