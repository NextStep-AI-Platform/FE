/**
 * Edit the user's own PDF CV in place: every changed field is located on the page, its text
 * operators are removed from the content stream and the new text is drawn at the same spot,
 * size and color. Anything that cannot be placed safely is reported and left untouched.
 * Runs entirely in the browser; the file never leaves the user's machine.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { CvStructured } from '../../types/cvStructured'
import { cvText, diffCv, type Replacement } from './diff'
import { blankOperators, scanPage, writeStreams, type PageScan, type ShowOp } from './contentStream'
import { countTokens, stripBullet, tokens } from './normalize'
import { buildLines, buildStream, extractItems, findAll, type Line, type PdfjsLike, type StreamChar, type TextItem } from './textLayer'

export type FontKind = 'sans' | 'sans-bold' | 'serif' | 'serif-bold'
export type Reason = 'applied' | 'not-found' | 'ambiguous' | 'unfit' | 'unsupported' | 'unverified'

export interface ChangeReport extends Replacement { reason: Reason; detail?: string }

export interface PdfEditDeps {
  pdfjs: PdfjsLike
  loadFont: (kind: FontKind) => Promise<Uint8Array>
}

export interface PdfEditOutcome {
  status: 'ok' | 'nothing' | 'failed'
  pdf?: Uint8Array
  reports: ChangeReport[]
  /** Text an ATS parser reads from the output file. */
  atsText: string
  error?: 'scanned' | 'encrypted' | 'unreadable' | 'mismatch' | 'different-file'
  /** Share of the analysed CV's words found in the chosen PDF (0..1). */
  similarity?: number
}

/** Below this share of matching words the chosen PDF is treated as a different file. */
export const MIN_SIMILARITY = 0.6

function similarity(cv: CvStructured, items: TextItem[]): number {
  const want = countTokens(tokens(cvText(cv)))
  const have = countTokens(items.flatMap(i => tokens(i.str)))
  let total = 0
  let hit = 0
  for (const [tok, n] of want) { total += n; hit += Math.min(n, have.get(tok) ?? 0) }
  return total ? hit / total : 0
}

interface Draw { x: number; y: number; text: string; size: number; font: FontKind; color: [number, number, number] }
interface Plan { rep: Replacement; page: number; ops: ShowOp[]; draws: Draw[]; oldText: string }

const SHRINK = [1, 0.96, 0.92]
/**
 * - Not subset: fontkit's subsetting of these TTFs renders as missing glyphs in Chrome's PDF viewer.
 * - No ccmp: it splits precomposed Vietnamese letters (e.g. "ọ") into a base and a mark glyph that has
 *   no code point, which pdf-lib writes as an empty ToUnicode entry and readers then misread.
 */
const EMBED_OPTIONS = { subset: false, features: { ccmp: false } }
const MAX_EXTRA_LINES = 2

const SERIF = /serif|times|georgia|garamond|cambria|book|merriweather|lora|playfair|minion|baskerville|didot|bodoni|palatino|caslon/i
const BOLD = /bold|black|heavy|semibold|demi|extrabold/i
export function fontKindFor(name: string): FontKind {
  const clean = name.replace(/^[A-Z]{6}\+/, '')
  const serif = SERIF.test(clean) && !/sans/i.test(clean)
  return `${serif ? 'serif' : 'sans'}${BOLD.test(clean) ? '-bold' : ''}` as FontKind
}

/** Greedy word wrap into slots of given widths. Returns the lines or null when it does not fit. */
export function wrapText(text: string, widths: number[], measure: (s: string) => number): string[] | null {
  const words = text.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    const slot = widths[out.length]
    if (slot === undefined) return null
    if (measure(candidate) <= slot) { current = candidate; continue }
    if (!current) return null // a single word wider than the slot
    out.push(current)
    current = word
    const nextSlot = widths[out.length]
    if (nextSlot === undefined || measure(current) > nextSlot) return null
  }
  if (current) out.push(current)
  return out.length <= widths.length ? out : null
}

const textOf = (stream: StreamChar[], from: number, to: number) =>
  stream.slice(from, to + 1).map(c => c.ch).join('')

export async function editOriginalPdf(bytes: Uint8Array, original: CvStructured, edited: CvStructured, deps: PdfEditDeps): Promise<PdfEditOutcome> {
  const reps = diffCv(original, edited)
  if (!reps.length) return { status: 'nothing', reports: [], atsText: '' }

  let source: { items: TextItem[] }
  try { source = await extractItems(deps.pdfjs, bytes) } catch { return { status: 'failed', reports: [], atsText: '', error: 'unreadable' } }
  if (source.items.filter(i => i.str.trim()).length < 5) return { status: 'failed', reports: [], atsText: '', error: 'scanned' }
  const sim = similarity(original, source.items)
  if (sim < MIN_SIMILARITY) return { status: 'failed', reports: [], atsText: '', error: 'different-file', similarity: sim }

  let probe: PDFDocument
  try { probe = await PDFDocument.load(bytes, { updateMetadata: false }) } catch (e) {
    const encrypted = /encrypt/i.test(String((e as Error)?.message ?? e))
    return { status: 'failed', reports: [], atsText: '', error: encrypted ? 'encrypted' : 'unreadable' }
  }

  const lines = buildLines(source.items)
  const stream = buildStream(lines)
  const scans = new Map<number, PageScan>()
  const scanOf = (p: number) => {
    if (!scans.has(p)) scans.set(p, scanPage(probe, probe.getPage(p)))
    return scans.get(p)!
  }
  const fonts = new Map<FontKind, ArrayBuffer>()
  const measureFont = new Map<FontKind, PDFFont>()
  probe.registerFontkit(fontkit)
  const measurer = async (kind: FontKind) => {
    if (!measureFont.has(kind)) {
      const data = await deps.loadFont(kind)
      fonts.set(kind, data.slice().buffer)
      measureFont.set(kind, await probe.embedFont(data, EMBED_OPTIONS))
    }
    return measureFont.get(kind)!
  }

  const reports: ChangeReport[] = []
  const plans: Plan[] = []
  const usedChars = new Set<number>()
  const usedOps = new Set<ShowOp>()

  for (const rep of reps) {
    const report = (reason: Reason, detail?: string) => reports.push({ ...rep, reason, detail })
    if (rep.kind === 'add') { report('unsupported', 'Nội dung mới không có vị trí sẵn trong file gốc'); continue }
    const hits = findAll(stream, stripBullet(rep.old))
    if (!hits.length) { report('not-found'); continue }
    if (hits.length > 1) { report('ambiguous'); continue }
    const [s, e] = hits[0]
    let overlap = false
    for (let k = s; k <= e; k++) if (usedChars.has(k)) overlap = true
    if (overlap) { report('unsupported', 'Trùng vị trí với thay đổi khác'); continue }

    const real = stream.slice(s, e + 1).map((c, k) => ({ c, k: s + k })).filter(x => x.c.item !== null)
    const lineIds = [...new Set(real.map(x => x.c.line))].sort((a, b) => a - b)
    const page = lines[lineIds[0]].page
    if (lineIds.some(l => lines[l].page !== page)) { report('unsupported', 'Nội dung nằm trên nhiều trang'); continue }

    const scan = scanOf(page)
    const segs = lineIds.map(l => {
      const chars = real.filter(x => x.c.line === l)
      const x0 = Math.min(...chars.map(x => x.c.x0))
      const x1 = Math.max(...chars.map(x => x.c.x1))
      const line = lines[l]
      const tol = 0.4 * line.size
      const ops = scan.ops.filter(op => !op.invisible && op.x1 > op.x0 + 0.01 && Math.abs(op.y0 - line.y) < tol
        && op.x0 < x1 - 0.2 && op.x1 > x0 + 0.2)
      return { l, line, x0, x1, ops }
    })
    if (segs.some(sg => !sg.ops.length)) { report('not-found', 'Không khớp được lệnh vẽ chữ'); continue }
    const allOps = segs.flatMap(sg => sg.ops)
    if (allOps.some(op => op.rotated || op.approximate || (scan.streams.get(op.stream)?.uses ?? 1) > 1 || usedOps.has(op))) {
      report('unsupported', 'Font hoặc cấu trúc PDF chưa hỗ trợ'); continue
    }

    // Text of the removed operators that is not part of the change is drawn again.
    const extent = segs.map(sg => ({ ox0: Math.min(...sg.ops.map(o => o.x0)), ox1: Math.max(...sg.ops.map(o => o.x1)) }))
    const inExtent = (c: StreamChar, i: number) => {
      const center = (c.x0 + c.x1) / 2
      return center > extent[i].ox0 - 0.5 && center < extent[i].ox1 + 0.5
    }
    let prefixStart = s
    let suffixEnd = e
    let messy = false
    stream.forEach((c, k) => {
      if (c.item === null || (k >= s && k <= e)) return
      const i = lineIds.indexOf(c.line)
      if (i === -1 || !inExtent(c, i)) return
      if (k < s && i === 0) prefixStart = Math.min(prefixStart, k)
      else if (k > e && i === lineIds.length - 1) suffixEnd = Math.max(suffixEnd, k)
      else messy = true
    })
    if (messy) { report('unsupported', 'Dòng chứa nội dung khác xen kẽ'); continue }
    const prefix = prefixStart < s ? textOf(stream, prefixStart, s - 1) : ''
    const suffix = suffixEnd > e ? textOf(stream, e + 1, suffixEnd) : ''
    const content = `${prefix}${rep.next}${suffix}`.replace(/\s+/g, ' ').trim()

    const first = segs[0].ops.reduce((a, b) => (b.x0 < a.x0 ? b : a))
    const kind = fontKindFor(first.font)
    const size = first.size
    const pageWidth = probe.getPage(page).getWidth()
    const pageItems = source.items.filter(it => it.page === page)
    const touchedItems = new Set(real.map(x => `${x.c.line}:${x.c.item}`))
    const untouched = (it: TextItem) => {
      const li = lines.findIndex(l => l.items.includes(it))
      const ii = lines[li]?.items.indexOf(it)
      return !touchedItems.has(`${li}:${ii}`)
    }
    const firstY = segs[0].ops[0].y0
    const columnRight = Math.max(
      ...extent.map(x => x.ox1),
      ...pageItems.filter(it => Math.abs(it.x - extent[0].ox0) < 3 * size && Math.abs(it.y - firstY) < 15 * size).map(it => it.x + it.w),
    )
    const slots = segs.map((sg, i) => {
      const x = i === 0 ? extent[0].ox0 : extent[i].ox0
      const nextStart = Math.min(...pageItems.filter(it => Math.abs(it.y - sg.line.y) < 0.4 * sg.line.size
        && it.x >= extent[i].ox1 - 0.5 && untouched(it)).map(it => it.x), Infinity)
      const right = Math.min(columnRight, nextStart - 0.3 * size, pageWidth - 0.5 * size)
      return { x, y: sg.ops[0].y0, width: right - x }
    })
    const gap = segs.length > 1 ? (segs[0].ops[0].y0 - segs[segs.length - 1].ops[0].y0) / (segs.length - 1) : 1.25 * size
    const last = slots[slots.length - 1]
    for (let k = 1; k <= MAX_EXTRA_LINES; k++) {
      const y = last.y - k * gap
      if (y < 0.75 * size + 10) break
      const blocked = pageItems.some(it => untouched(it) && it.y < last.y - 0.3 * size && it.y > y - 1.2 * size
        && it.x < last.x + last.width && it.x + it.w > last.x)
      if (blocked) break
      slots.push({ x: last.x, y, width: last.width })
    }
    if (slots.some(sl => sl.width <= size)) { report('unfit'); continue }

    const font = await measurer(kind)
    let laid: { lines: string[]; size: number } | null = null
    for (const factor of SHRINK) {
      const sz = size * factor
      const wrapped = content ? wrapText(content, slots.map(sl => sl.width), str => font.widthOfTextAtSize(str, sz)) : []
      if (wrapped) { laid = { lines: wrapped, size: sz }; break }
    }
    if (!laid) { report('unfit'); continue }
    const draws = laid.lines.map((text, i) => ({ x: slots[i].x, y: slots[i].y, text, size: laid!.size, font: kind, color: first.color }))

    for (let k = s; k <= e; k++) usedChars.add(k)
    for (let k = prefixStart; k <= suffixEnd; k++) usedChars.add(k)
    allOps.forEach(op => usedOps.add(op))
    plans.push({ rep, page, ops: allOps, draws, oldText: textOf(stream, s, e) })
  }

  const originalTokens = countTokens(source.items.flatMap(i => tokens(i.str)))

  const render = async (chosen: Plan[]) => {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    doc.registerFontkit(fontkit)
    const embedded = new Map<FontKind, PDFFont>()
    const byPage = new Map<number, Plan[]>()
    for (const p of chosen) byPage.set(p.page, [...(byPage.get(p.page) ?? []), p])
    for (const [pageIndex, pagePlans] of byPage) {
      const page: PDFPage = doc.getPage(pageIndex)
      const scan = scanPage(doc, page)
      // Plans were made on another copy: match operators by stream and byte offset.
      const wanted = new Set(pagePlans.flatMap(p => p.ops.map(o => `${o.stream}@${o.operandStart}`)))
      const edited = new Map<string, Uint8Array>()
      for (const [key, info] of scan.streams) {
        const ops = scan.ops.filter(o => o.stream === key && wanted.has(`${o.stream}@${o.operandStart}`))
        if (ops.length) edited.set(key, blankOperators(info.bytes, ops))
      }
      writeStreams(doc, page, edited, scan.streams)
      for (const d of pagePlans.flatMap(p => p.draws)) {
        if (!embedded.has(d.font)) embedded.set(d.font, await doc.embedFont(fonts.get(d.font)!, EMBED_OPTIONS))
        page.drawText(d.text, { x: d.x, y: d.y, size: d.size, font: embedded.get(d.font)!, color: rgb(...d.color) })
      }
    }
    return doc.save({ useObjectStreams: false })
  }

  const verify = async (out: Uint8Array, chosen: Plan[]) => {
    const { items } = await extractItems(deps.pdfjs, out)
    const expected = new Map(originalTokens)
    for (const p of chosen) {
      for (const t of tokens(p.oldText)) expected.set(t, (expected.get(t) ?? 0) - 1)
      for (const t of tokens(p.rep.next)) expected.set(t, (expected.get(t) ?? 0) + 1)
    }
    const actual = countTokens(items.flatMap(i => tokens(i.str)))
    const keys = new Set([...expected.keys(), ...actual.keys()])
    for (const k of keys) if ((expected.get(k) ?? 0) !== (actual.get(k) ?? 0)) return null
    return items
  }

  let chosen = plans
  let out = chosen.length ? await render(chosen) : null
  let items = out ? await verify(out, chosen) : null
  if (out && !items) {
    // Keep only the changes that verify one by one.
    chosen = []
    for (const p of plans) {
      const trial = await render([...chosen, p])
      if (await verify(trial, [...chosen, p])) chosen.push(p)
      else reports.push({ ...p.rep, reason: 'unverified', detail: 'Không kiểm chứng được kết quả' })
    }
    out = chosen.length ? await render(chosen) : null
    items = out ? await verify(out, chosen) : null
  }
  for (const p of chosen) reports.push({ ...p.rep, reason: 'applied' })
  const order = new Map(reps.map((r, i) => [r.path, i]))
  reports.sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0))

  if (!out || !items) return { status: chosen.length ? 'failed' : 'nothing', reports, atsText: '', error: chosen.length ? 'mismatch' : undefined, similarity: sim }
  const atsText = buildLines(items).map((l: Line) => l.items.map(i => i.str).join(' ')).join('\n')
  return { status: 'ok', pdf: out, reports, atsText, similarity: sim }
}

export { diffCv } from './diff'
