/**
 * Read the look of an uploaded CV PDF (accent color, sidebar, columns, font, section order, photo)
 * so the CV can be rebuilt in a template that resembles it when editing the file itself is not
 * possible or applies too few changes. Only page 1 decides the layout; headings on every page
 * decide the section order.
 */
import { PDFDocument } from 'pdf-lib'
import type { CvSectionKey, OriginalStyle } from '../../data/cvTemplates'
import { scanPage, type ShowOp } from './contentStream'
import { headingOf } from './locate'
import { buildLines, extractItems, type PdfjsLike } from './textLayer'

type Rgb = [number, number, number]
const hex = (c: Rgb) => `#${c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const saturation = ([r, g, b]: Rgb) => Math.max(r, g, b) - Math.min(r, g, b)
const nearWhite = (c: Rgb) => luminance(c) > 0.94 && saturation(c) < 0.06
const colorful = (c: Rgb) => saturation(c) > 0.12 && luminance(c) < 0.85
const SERIF = /times|serif|georgia|garamond|cambria|tinos|minion|palatino|book ?antiqua|baskerville/i
const DEFAULT_ACCENT = '#1e3a5f'

export const SECTION_KEYS: CvSectionKey[] = ['summary', 'experience', 'projects', 'education', 'skills', 'certifications', 'awards']

export async function extractStyle(bytes: Uint8Array, pdfjs: PdfjsLike): Promise<OriginalStyle> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })
  const page = doc.getPage(0)
  const { width: W, height: H } = page.getSize()
  const scan = scanPage(doc, page)
  const ops = scan.ops.filter(o => !o.invisible && o.x1 - o.x0 > 0.5)
  const { items } = await extractItems(pdfjs, bytes)
  const lines = buildLines(items)

  // Body size and font: the size and family covering the most text width.
  const weight = new Map<string, number>()
  const add = (k: string, w: number) => weight.set(k, (weight.get(k) ?? 0) + w)
  for (const o of ops) add(`${Math.round(o.size * 2) / 2}|${SERIF.test(o.font) ? 'serif' : 'sans'}`, o.x1 - o.x0)
  const [bodyKey] = [...weight].sort((a, b) => b[1] - a[1])[0] ?? ['10|sans']
  const [bodySizeText, font] = bodyKey.split('|') as [string, 'sans' | 'serif']
  const bodySize = Number(bodySizeText)

  // Sidebar: a tall filled rectangle at a page edge.
  const sidebarRect = scan.graphics
    .filter(g => g.kind === 'path' && g.fill && !nearWhite(g.fill) && g.y1 - g.y0 > 0.6 * H
      && g.x1 - g.x0 > 0.18 * W && g.x1 - g.x0 < 0.48 * W && (g.x0 < 0.05 * W || g.x1 > 0.95 * W))
    .sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))[0]

  let layout: OriginalStyle['layout'] = 'single'
  let sidebarPosition: OriginalStyle['sidebarPosition'] = 'left'
  let sidebarWidth = 1 / 3
  let sidebarStyle: OriginalStyle['sidebarStyle'] = 'plain'
  let sidebarColor: string | undefined
  if (sidebarRect?.fill) {
    layout = 'two-column'
    sidebarPosition = sidebarRect.x0 < 0.05 * W ? 'left' : 'right'
    sidebarWidth = (Math.min(W, sidebarRect.x1) - Math.max(0, sidebarRect.x0)) / W
    sidebarStyle = luminance(sidebarRect.fill) < 0.5 ? 'filled' : 'tinted'
    sidebarColor = hex(sidebarRect.fill)
  } else {
    const gutter = findGutter(ops, W, H)
    if (gutter) {
      layout = 'two-column'
      // The narrower text block is the sidebar; its share is measured on the text, not the margins.
      sidebarPosition = gutter.left <= gutter.right ? 'left' : 'right'
      sidebarWidth = Math.min(gutter.left, gutter.right) / (gutter.left + gutter.right)
    }
  }

  // Accent: the color of section headings, else the most used colorful text or shape.
  const headingLines = lines.filter(l => headingOf(l.items.map(i => i.str).join(' ')))
  const opsOnLine = (page: number, y: number) => (page === 0 ? ops.filter(o => Math.abs(o.y0 - y) < 1.5) : [])
  const headingColors = headingLines.flatMap(l => opsOnLine(l.page, l.y).map(o => o.color)).filter(colorful)
  const colorWeight = new Map<string, number>()
  for (const c of headingColors) colorWeight.set(hex(c), (colorWeight.get(hex(c)) ?? 0) + 10)
  for (const o of ops) if (colorful(o.color)) colorWeight.set(hex(o.color), (colorWeight.get(hex(o.color)) ?? 0) + (o.x1 - o.x0) / 100)
  for (const g of scan.graphics) {
    if (g.kind === 'path' && g.fill && colorful(g.fill) && g !== sidebarRect) {
      colorWeight.set(hex(g.fill), (colorWeight.get(hex(g.fill)) ?? 0) + Math.min(5, ((g.x1 - g.x0) * (g.y1 - g.y0)) / 2000))
    }
  }
  const accent = [...colorWeight].sort((a, b) => b[1] - a[1])[0]?.[0]
    ?? (sidebarRect?.fill && luminance(sidebarRect.fill) < 0.5 ? hex(sidebarRect.fill) : DEFAULT_ACCENT)

  // Section order from headings across all pages, in reading order.
  const sectionOrder: CvSectionKey[] = []
  for (const l of headingLines) {
    let key = headingOf(l.items.map(i => i.str).join(' ')) as string
    if (key === 'languages') key = 'skills'
    if ((SECTION_KEYS as string[]).includes(key) && !sectionOrder.includes(key as CvSectionKey)) sectionOrder.push(key as CvSectionKey)
  }

  // Header: the largest text on page 1 (the name), centered or not.
  const name = ops.filter(o => o.y0 > 0.6 * H).sort((a, b) => b.size - a.size)[0]
  const headerAlign: OriginalStyle['headerAlign'] = name && name.size > bodySize * 1.4
    && Math.abs((name.x0 + name.x1) / 2 - W / 2) < 0.06 * W ? 'center' : 'left'

  // Photo: a portrait-ish image in the top part of page 1.
  const photo = scan.graphics.some(g => g.kind === 'image' && g.y0 > 0.55 * H
    && g.x1 - g.x0 > 40 && g.x1 - g.x0 < 0.4 * W && (g.y1 - g.y0) / (g.x1 - g.x0) > 0.7 && (g.y1 - g.y0) / (g.x1 - g.x0) < 1.6)

  return { accent, layout, sidebarPosition, sidebarWidth, sidebarStyle, sidebarColor, font, headerAlign, bodySize, sectionOrder, photo }
}

/**
 * A vertical band no text crosses, with substantial text on both sides, below the header.
 * Returns its middle x and the text width on each side.
 */
function findGutter(ops: ShowOp[], W: number, H: number): { x: number; left: number; right: number } | null {
  const body = ops.filter(o => o.y0 < 0.82 * H && o.y0 > 0.05 * H)
  if (body.length < 12) return null
  let best: { x: number; score: number } | null = null
  let runStart = -1
  for (let x = 0.2 * W; x <= 0.8 * W; x += 2) {
    const crossed = body.some(o => o.x0 < x - 1 && o.x1 > x + 1)
    if (!crossed && runStart < 0) runStart = x
    if ((crossed || x + 2 > 0.8 * W) && runStart >= 0) {
      const end = crossed ? x - 2 : x
      const mid = (runStart + end) / 2
      if (end - runStart >= 8) {
        const left = body.filter(o => o.x1 <= mid).length
        const right = body.filter(o => o.x0 >= mid).length
        const score = Math.min(left, right)
        if (left >= 6 && right >= 6 && (!best || score > best.score)) best = { x: mid, score }
      }
      runStart = -1
    }
  }
  if (!best) return null
  const mid = best.x
  const leftOps = body.filter(o => o.x1 <= mid)
  const rightOps = body.filter(o => o.x0 >= mid)
  return {
    x: mid,
    left: Math.max(...leftOps.map(o => o.x1)) - Math.min(...leftOps.map(o => o.x0)),
    right: Math.max(...rightOps.map(o => o.x1)) - Math.min(...rightOps.map(o => o.x0)),
  }
}
