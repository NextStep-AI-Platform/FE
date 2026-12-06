/**
 * Edit the user's own PDF CV in place: every changed field is located on the page, its text
 * operators are removed from the content stream and the new text is drawn at the same spot,
 * size and color. Anything that cannot be placed safely is reported and left untouched.
 * Runs entirely in the browser; the file never leaves the user's machine.
 */
import {
  PDFArray, PDFDocument, PDFHexString, PDFNumber, PDFOperator, PDFRef, beginText, endText, popGraphicsState, pushGraphicsState,
  rgb, setCharacterSpacing, setCharacterSqueeze, setFillingRgbColor, setFontAndSize, setTextMatrix, setWordSpacing,
  type PDFFont, type PDFPage,
} from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { CvStructured } from '../../types/cvStructured'
import { cvLeaves, cvText, diffCv, type Replacement } from './diff'
import { blankEdits, scanPage, spliceStream, writeStreams, type PageScan, type ShowOp, type StreamEdit } from './contentStream'
import { columnAt, lineRightAt, offsetAt, planShifts, shiftAnnotations, widenColumns, type Shift } from './reflow'
import { countTokens, tokens } from './normalize'
import { locateLeaves, type Hit } from './locate'
import { SPACE_EM, reusableFont, reusableWidth, type ReusableFont } from './fonts'
import { buildLines, buildStream, extractItems, type Line, type PdfjsLike, type StreamChar, type TextItem } from './textLayer'

/** Substitute fonts: metric-compatible ones for Arial/Helvetica, Times and Calibri, Noto otherwise. */
export type FontFamily = 'sans' | 'serif' | 'arimo' | 'tinos' | 'carlito'
export type FontKind = FontFamily | `${FontFamily}-bold`
export type Reason = 'applied' | 'not-found' | 'ambiguous' | 'unfit' | 'unsupported' | 'unverified'

/** A place in the PDF where an ambiguous value appears; `s` identifies it for `PdfEditOptions.picks`. */
export interface Candidate {
  /** Pass this back in `PdfEditOptions.picks`. */
  s: number
  e: number
  /** 1-based page number. */
  page: number
  context: string
  /** The context split around the match, for highlighting. */
  before: string
  match: string
  after: string
  box?: Box
}

export interface ChangeReport extends Replacement {
  reason: Reason
  detail?: string
  /** The old text was found by a fuzzy match (the parsed CV differs slightly from the PDF). */
  fuzzy?: boolean
  candidates?: Candidate[]
  /** Where the change is (or would be) on the output pages, PDF units with the origin at the bottom left. */
  boxes?: Box[]
}

export interface Box { page: number; x0: number; y0: number; x1: number; y1: number }

export interface PdfEditDeps {
  pdfjs: PdfjsLike
  loadFont: (kind: FontKind) => Promise<Uint8Array>
}

export interface PdfEditOptions {
  /** Location chosen by the user for an ambiguous path: path → `Candidate.s`. */
  picks?: Record<string, number>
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

interface Draw {
  x: number; y: number; text: string; size: number; font: FontKind; color: [number, number, number]
  /** Draw with the PDF's own font instead of `font`. */
  reuse?: { ref: [number, number]; tc: number; tw: number; tz: number }
}
interface Plan {
  reps: Replacement[]; page: number; ops: ShowOp[]; draws: Draw[]; oldText: string; newText: string
  /** Content below is pushed down (or pulled up) to make room. */
  shift?: Shift
}
/** A list item that needs a line of its own (not an inline "a, b, c" list). */
interface LineInsert { rep: Replacement; anchor: Hit; after: boolean; fuzzy?: boolean }
const MAX_GROW_LINES = 8
/** One text substitution on the stream: [s, e] becomes `text` (an insertion has e = s - 1). */
interface Sub { rep: Replacement; s: number; e: number; text: string; span: [number, number]; fuzzy?: boolean }

const SHRINK = [1, 0.96, 0.92]
/**
 * - Not subset: fontkit's subsetting of these TTFs renders as missing glyphs in Chrome's PDF viewer.
 * - No ccmp: it splits precomposed Vietnamese letters (e.g. "ọ") into a base and a mark glyph that has
 *   no code point, which pdf-lib writes as an empty ToUnicode entry and readers then misread.
 */
const EMBED_OPTIONS = { subset: false, features: { ccmp: false } }
const MAX_EXTRA_LINES = 2
const LIST_SEPARATOR = /^\s*[,;|•·/]\s*$/
const BULLET_ONLY = /^\s*[•●▪◦‣∙·*\-–—➢►✓✔]?\s*$/

const SERIF = /serif|times|georgia|garamond|cambria|book|merriweather|lora|playfair|minion|baskerville|didot|bodoni|palatino|caslon/i
const BOLD = /bold|black|heavy|semibold|demi|extrabold/i
export function fontKindFor(name: string): FontKind {
  const clean = name.replace(/^[A-Z]{6}\+/, '')
  const family: FontFamily = /arial|helvetica|arimo|liberation ?sans/i.test(clean) ? 'arimo'
    : /times|tinos|liberation ?serif/i.test(clean) ? 'tinos'
      : /calibri|carlito/i.test(clean) ? 'carlito'
        : SERIF.test(clean) && !/sans/i.test(clean) ? 'serif' : 'sans'
  return `${family}${BOLD.test(clean) ? '-bold' : ''}` as FontKind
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
  stream.slice(Math.max(0, from), to + 1).map(c => c.ch).join('')
/** Original characters (not normalized), for text that is drawn again. */
const rawTextOf = (stream: StreamChar[], from: number, to: number) =>
  stream.slice(Math.max(0, from), to + 1).map(c => c.raw ?? c.ch).join('')

export async function editOriginalPdf(
  bytes: Uint8Array, original: CvStructured, edited: CvStructured, deps: PdfEditDeps, opts: PdfEditOptions = {},
): Promise<PdfEditOutcome> {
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

  // ---- 1. Locate every leaf of the original CV, then turn changes into stream substitutions.
  const leaves = cvLeaves(original)
  const locs = locateLeaves(leaves, stream, lines)
  for (const [path, s] of Object.entries(opts.picks ?? {})) {
    const loc = locs.get(path)
    const chosen = loc?.candidates.find(h => h.s === s)
    if (loc && chosen) loc.hit = chosen
  }
  const lineOf = (k: number) => stream[Math.min(Math.max(k, 0), stream.length - 1)].line
  const lineStart = (k: number) => { let i = k; while (i > 0 && stream[i - 1].line === stream[k].line) i--; return i }
  const candidatesOf = (hits: Hit[]): Candidate[] => hits.slice(0, 8).map(h => {
    const before = `${h.s > 40 ? '…' : ''}${rawTextOf(stream, h.s - 40, h.s - 1).trimStart()}`
    const match = rawTextOf(stream, h.s, h.e)
    const after = `${rawTextOf(stream, h.e + 1, h.e + 40).trimEnd()}${h.e + 40 < stream.length - 1 ? '…' : ''}`
    return { s: h.s, e: h.e, page: lines[lineOf(h.s)].page + 1, context: `${before}${match}${after}`, before, match, after }
  })
  const located = (list: string) => leaves.filter(([p]) => p.startsWith(`${list}[`))
    .map(([path]) => ({ path, hit: locs.get(path)?.hit })).filter((x): x is { path: string; hit: Hit } => !!x.hit)
    .sort((a, b) => a.hit.s - b.hit.s)
  const separator = (a: Hit, b: Hit) => {
    if (b.s <= a.e || lineOf(a.e) !== lineOf(b.s)) return null
    const between = textOf(stream, a.e + 1, b.s - 1)
    return LIST_SEPARATOR.test(between) ? between : null
  }

  const repIndex = new Map(reps.map((r, i) => [r, i]))
  const reports: Array<[number, ChangeReport]> = []
  const report = (rep: Replacement, reason: Reason, extra: Partial<ChangeReport> = {}) =>
    reports.push([repIndex.get(rep) ?? 0, { ...rep, reason, ...extra }])

  const subs: Sub[] = []
  const lineInserts: LineInsert[] = []
  for (const rep of reps) {
    if (rep.kind === 'add') {
      const after = rep.after ? locs.get(rep.after)?.hit : undefined
      const before = rep.before ? locs.get(rep.before)?.hit : undefined
      if (!rep.list || (!after && !before)) { report(rep, 'unsupported', { detail: 'Mục mới chưa có chỗ trong file gốc' }); continue }
      const sibs = located(rep.list)
      const anchor = (after ?? before)!
      const at = sibs.findIndex(x => x.hit === anchor)
      const sep = (at > 0 ? separator(sibs[at - 1].hit, anchor) : null) ?? (at >= 0 && at + 1 < sibs.length ? separator(anchor, sibs[at + 1].hit) : null)
      if (!sep) { lineInserts.push({ rep, anchor, after: !!after }); continue }
      if (after) subs.push({ rep, s: after.e + 1, e: after.e, text: `${sep}${rep.next}`, span: [after.s, after.e] })
      else subs.push({ rep, s: before!.s, e: before!.s - 1, text: `${rep.next}${sep}`, span: [before!.s, before!.e] })
      continue
    }
    const loc = locs.get(rep.path)
    if (!loc?.hit) {
      if (loc && loc.candidates.length > 1) report(rep, 'ambiguous', { candidates: candidatesOf(loc.candidates) })
      else report(rep, 'not-found')
      continue
    }
    let { s, e } = loc.hit
    if (rep.kind === 'delete') {
      const sibs = rep.list ? located(rep.list) : []
      const at = sibs.findIndex(x => x.hit === loc.hit)
      const next = at >= 0 ? sibs[at + 1] : undefined
      const prev = at > 0 ? sibs[at - 1] : undefined
      if (next && separator(loc.hit, next.hit)) e = next.hit.s - 1
      else if (prev && separator(prev.hit, loc.hit)) s = prev.hit.e + 1
      else if (BULLET_ONLY.test(textOf(stream, lineStart(s), s - 1))) s = lineStart(s) // the bullet goes too
    }
    subs.push({ rep, s, e, text: rep.next, span: [s, e], fuzzy: loc.hit.fuzzy })
  }

  // Overlapping substitutions cannot both apply.
  subs.sort((a, b) => a.s - b.s || a.e - b.e)
  const kept: Sub[] = []
  for (const sub of subs) {
    const empty = sub.e < sub.s
    const clash = kept.some(k => k.e >= k.s && !empty && sub.s <= k.e && k.s <= sub.e)
    if (clash) report(sub.rep, 'unsupported', { detail: 'Trùng vị trí với thay đổi khác' })
    else kept.push(sub)
  }

  // ---- 2. Changes on the same line are rewritten together.
  const parent = kept.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const lineOwner = new Map<number, number>()
  kept.forEach((sub, i) => {
    for (let k = sub.span[0]; k <= sub.span[1]; k++) {
      const l = stream[k].line
      const owner = lineOwner.get(l)
      if (owner === undefined) lineOwner.set(l, i)
      else parent[find(i)] = find(owner)
    }
  })
  const clusters = new Map<number, Sub[]>()
  kept.forEach((sub, i) => clusters.set(find(i), [...(clusters.get(find(i)) ?? []), sub]))

  const fuzzyOfSub = new Map(kept.map(sub => [sub.rep, sub.fuzzy]))
  let shiftOrder = 0
  /** Wraps text for a given original operator: its own font when it has every glyph, else a substitute. */
  const typesetter = async (op: ShowOp, content: string) => {
    const kind = fontKindFor(op.font)
    const own: ReusableFont | null = reusableFont(probe, op.fontRef)
    const reuse = own && [...content].every(ch => ch === ' ' || own.encode(ch)) ? own : null
    const font = reuse ? null : await measurer(kind)
    const measure = (str: string, sz: number) => (reuse
      ? reusableWidth(reuse, str, sz, op.tc, op.tw, op.tz) ?? Infinity
      : font!.widthOfTextAtSize(str, sz))
    const fn = (widths: number[], size: number, shrink = true): { lines: string[]; size: number } | null => {
      for (const factor of shrink ? SHRINK : [1]) {
        const sz = size * factor
        const wrapped = content ? wrapText(content, widths, str => measure(str, sz)) : []
        if (wrapped) return { lines: wrapped, size: sz }
      }
      return null
    }
    return Object.assign(fn, {
      kind,
      reuse: reuse && op.fontRef
        ? { ref: [op.fontRef.objectNumber, op.fontRef.generationNumber] as [number, number], tc: op.tc, tw: op.tw, tz: op.tz }
        : undefined,
    })
  }
  /** Baseline distance to the neighbouring line of the same column (above first, else below). */
  const linePitch = (page: number, line: Line, size: number, x: number): number | undefined => {
    const near = source.items.filter(it => it.page === page && Math.abs(it.x - x) < 3 * size && it.str.trim())
    const above = near.filter(it => it.y > line.y + 0.3 * size).map(it => it.y - line.y)
    const below = near.filter(it => it.y < line.y - 0.3 * size).map(it => line.y - it.y)
    for (const list of [above, below]) {
      const d = list.length ? Math.min(...list) : undefined
      if (d !== undefined && d >= 0.9 * size && d <= 2.2 * size) return d
    }
    return undefined
  }
  /** Distance from one list item's last line to the next item's first line. */
  const itemPitch = (ins: LineInsert, page: number, size: number): number | undefined => {
    const sibs = ins.rep.list ? located(ins.rep.list) : []
    const gaps: number[] = []
    for (let i = 0; i + 1 < sibs.length; i++) {
      const a = lines[lineOf(sibs[i].hit.e)]
      const b = lines[lineOf(sibs[i + 1].hit.s)]
      if (a.page !== page || b.page !== page) continue
      const d = a.y - b.y
      if (d >= 0.9 * size && d <= 3 * size) gaps.push(d)
    }
    return gaps.length ? Math.min(...gaps) : undefined
  }

  const plans: Plan[] = []
  const usedOps = new Set<ShowOp>()
  for (const group of clusters.values()) {
    const groupReps = group.map(g => g.rep)
    const fail = (reason: Reason, detail?: string) => group.forEach(g => report(g.rep, reason, { detail, fuzzy: g.fuzzy }))
    const s = Math.min(...group.map(g => g.span[0]))
    const e = Math.max(...group.map(g => g.span[1]))
    let rebuilt = ''
    let k = s
    for (const g of [...group].sort((a, b) => a.s - b.s || a.e - b.e)) {
      if (g.s > k) rebuilt += rawTextOf(stream, k, g.s - 1)
      rebuilt += g.text
      k = Math.max(k, g.e + 1)
    }
    if (k <= e) rebuilt += rawTextOf(stream, k, e)

    const real = stream.slice(s, e + 1).map((c, i) => ({ c, k: s + i })).filter(x => x.c.item !== null)
    const lineIds = [...new Set(real.map(x => x.c.line))].sort((a, b) => a - b)
    if (!lineIds.length) { fail('not-found'); continue }
    const page = lines[lineIds[0]].page
    if (lineIds.some(l => lines[l].page !== page)) { fail('unsupported', 'Nội dung nằm trên nhiều trang'); continue }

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
    if (segs.some(sg => !sg.ops.length)) { fail('not-found', 'Không khớp được lệnh vẽ chữ'); continue }
    const allOps = segs.flatMap(sg => sg.ops)
    if (allOps.some(op => op.rotated || op.approximate || (scan.streams.get(op.stream)?.uses ?? 1) > 1 || usedOps.has(op))) {
      fail('unsupported', 'Font hoặc cấu trúc PDF chưa hỗ trợ'); continue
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
    stream.forEach((c, i) => {
      if (c.item === null || (i >= s && i <= e)) return
      const li = lineIds.indexOf(c.line)
      if (li === -1 || !inExtent(c, li)) return
      if (i < s && li === 0) prefixStart = Math.min(prefixStart, i)
      else if (i > e && li === lineIds.length - 1) suffixEnd = Math.max(suffixEnd, i)
      else messy = true
    })
    if (messy) { fail('unsupported', 'Dòng chứa nội dung khác xen kẽ'); continue }
    const prefix = prefixStart < s ? rawTextOf(stream, prefixStart, s - 1) : ''
    const suffix = suffixEnd > e ? rawTextOf(stream, e + 1, suffixEnd) : ''
    const content = `${prefix}${rebuilt}${suffix}`.replace(/\s+/g, ' ').trim()

    const first = segs[0].ops.reduce((a, b) => (b.x0 < a.x0 ? b : a))
    const kind = fontKindFor(first.font)
    const size = first.size
    const pageWidth = probe.getPage(page).getWidth()
    const pageItems = source.items.filter(it => it.page === page)
    const touchedItems = new Set(real.map(x => `${x.c.line}:${x.c.item}`))
    for (let i = prefixStart; i <= suffixEnd; i++) if (stream[i].item !== null) touchedItems.add(`${stream[i].line}:${stream[i].item}`)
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
    // A "Label: value" line has no other line starting at the value's x: use the text column it sits in.
    const columnEdge = lineRightAt(source.items, scan.graphics, page, extent[0].ox0, firstY, size, columnRight)
    const slots = segs.map((sg, i) => {
      const x = extent[i].ox0
      const nextStart = Math.min(...pageItems.filter(it => Math.abs(it.y - sg.line.y) < 0.4 * sg.line.size
        && it.x >= extent[i].ox1 - 0.5 && untouched(it)).map(it => it.x), Infinity)
      const right = Math.min(i === 0 ? columnEdge : columnRight, nextStart - 0.3 * size, pageWidth - 0.5 * size)
      return { x, y: sg.ops[0].y0, width: right - x }
    })
    const gap = segs.length > 1 ? (segs[0].ops[0].y0 - segs[segs.length - 1].ops[0].y0) / (segs.length - 1) : 1.25 * size
    const last = slots[slots.length - 1]
    for (let n = 1; n <= MAX_EXTRA_LINES; n++) {
      const y = last.y - n * gap
      if (y < 0.75 * size + 10) break
      const blocked = pageItems.some(it => untouched(it) && it.y < last.y - 0.3 * size && it.y > y - 1.2 * size
        && it.x < last.x + last.width && it.x + it.w > last.x)
      if (blocked) break
      slots.push({ x: last.x, y, width: last.width })
    }
    if (slots.some(sl => sl.width <= size)) { fail('unfit'); continue }

    const typeset = await typesetter(first, content)
    let laid = typeset(slots.map(sl => sl.width), size)
    let shift: Shift | undefined
    const column = (cut: number) => columnAt(source.items, page, last.x, cut, size)
    if (!laid && content) {
      // Not enough room: add lines below and push the rest of the column down.
      for (let extra = 1; extra <= MAX_GROW_LINES && !laid; extra++) {
        const widths = [...slots.map(sl => sl.width), ...new Array<number>(extra).fill(last.width)]
        laid = typeset(widths, size, false)
        if (laid) {
          const lastSlot = slots[slots.length - 1]
          for (let k = 1; k <= extra; k++) slots.push({ x: last.x, y: lastSlot.y - k * gap, width: last.width })
          const cut = lastSlot.y - 0.1 * size
          const [left, right] = column(cut)
          shift = { page, cut, dy: extra * gap, left, right, order: shiftOrder++ }
        }
      }
    }
    if (!laid) { fail('unfit'); continue }
    if (!content) {
      // Whole lines removed: pull the content below up, if nothing else shares those lines.
      const fullLines = segs.every(sg => pageItems.every(it => Math.abs(it.y - sg.line.y) >= 0.4 * sg.line.size || !untouched(it) || !it.str.trim()))
      const pitch = linePitch(page, segs[segs.length - 1].line, size, last.x)
      if (fullLines && pitch) {
        const cut = segs[segs.length - 1].line.y - 0.1 * size
        const [left, right] = column(cut)
        shift = { page, cut, dy: -segs.length * pitch, left, right, order: shiftOrder++ }
      }
    }
    const draws: Draw[] = laid.lines.map((text, i) => ({ x: slots[i].x, y: slots[i].y, text, size: laid!.size, font: typeset.kind, color: first.color, reuse: typeset.reuse }))

    allOps.forEach(op => usedOps.add(op))
    plans.push({ reps: groupReps, page, ops: allOps, draws, oldText: textOf(stream, s, e), newText: rebuilt, shift })
  }

  // ---- 2b. List items that need their own line: a new line under (or above) a sibling.
  for (const ins of lineInserts) {
    const fail = (reason: Reason, detail?: string) => report(ins.rep, reason, { detail })
    const anchorChars = stream.slice(ins.anchor.s, ins.anchor.e + 1).filter(c => c.item !== null)
    const anchorLines = [...new Set(anchorChars.map(c => c.line))].sort((a, b) => a - b)
    if (!anchorLines.length) { fail('unsupported', 'Không xác định được vị trí chèn'); continue }
    const page = lines[anchorLines[0]].page
    const firstLine = lines[anchorLines[0]]
    const lastLine = lines[anchorLines[anchorLines.length - 1]]
    const scan = scanOf(page)
    const textX = stream[ins.anchor.s].x0
    const textOps = scan.ops.filter(op => !op.invisible && Math.abs(op.y0 - firstLine.y) < 0.4 * firstLine.size && op.x1 > textX + 0.2 && op.x0 < textX + firstLine.size)
    if (!textOps.length) { fail('unsupported', 'Không khớp được lệnh vẽ chữ'); continue }
    const first = textOps.reduce((a, b) => (Math.abs(b.x0 - textX) < Math.abs(a.x0 - textX) ? b : a))
    const size = first.size
    const pageWidth = probe.getPage(page).getWidth()
    const ls = lineStart(ins.anchor.s)
    const lead = rawTextOf(stream, ls, ins.anchor.s - 1)
    const bullet = BULLET_ONLY.test(lead) && lead.trim() ? lead.trim() : ''
    const bulletX = bullet ? stream[ls].x0 : 0
    const bulletOp = bullet ? scan.ops.find(op => Math.abs(op.y0 - firstLine.y) < 0.4 * firstLine.size && op.x0 <= bulletX + 0.5 && op.x1 >= bulletX + 0.5) : undefined
    const pitch = itemPitch(ins, page, size) ?? linePitch(page, lastLine, size, textX) ?? 1.25 * size
    const right = Math.min(pageWidth - 0.5 * size, lineRightAt(source.items, scan.graphics, page, textX, lastLine.y, size, Math.max(...source.items
      .filter(it => it.page === page && Math.abs(it.x - textX) < 3 * size && Math.abs(it.y - firstLine.y) < 15 * size).map(it => it.x + it.w))))
    const width = right - textX
    if (width <= 3 * size) { fail('unfit'); continue }
    const typeset = await typesetter(first, ins.rep.next)
    let laid: { lines: string[]; size: number } | null = null
    for (let n = 1; n <= MAX_GROW_LINES && !laid; n++) laid = typeset(new Array<number>(n).fill(width), size)
    if (!laid) { fail('unfit'); continue }
    // Below the sibling's last drawn line (it may itself have grown), or in its place when inserting before it.
    const anchorPlan = plans.find(p => p.ops.some(op => anchorChars.some(c => Math.abs(op.y0 - lines[c.line].y) < 0.4 * size && op.x0 <= c.x0 + 0.5 && op.x1 >= c.x1 - 0.5)))
    const baseY = ins.after ? Math.min(lastLine.y, ...(anchorPlan?.draws.map(d => d.y) ?? [])) : firstLine.y
    const ys = laid.lines.map((_, i) => (ins.after ? baseY - pitch * (i + 1) : baseY - pitch * i))
    const cut = ins.after ? baseY - 0.1 * size : baseY + 0.9 * size
    const [left, colRight] = columnAt(source.items, page, textX, cut, size)
    const shift: Shift = { page, cut, dy: laid.lines.length * pitch, left, right: colRight, order: shiftOrder++ }
    const draws: Draw[] = laid.lines.map((text, i) => ({ x: textX, y: ys[i], text, size: laid!.size, font: typeset.kind, color: first.color, reuse: typeset.reuse }))
    if (bullet && bulletOp) {
      const bulletSet = await typesetter(bulletOp, bullet)
      draws.push({ x: bulletX, y: ys[0], text: bullet, size: bulletOp.size, font: bulletSet.kind, color: bulletOp.color, reuse: bulletSet.reuse })
    }
    plans.push({ reps: [ins.rep], page, ops: [], draws, oldText: '', newText: ins.rep.next, shift })
  }

  // ---- 2c. Check that every page's moves can be done; drop the latest move on a page until they can.
  const skipOps = () => new Set(plans.flatMap(p => p.ops))
  for (const page of new Set(plans.filter(p => p.shift).map(p => p.page))) {
    widenColumns(scanOf(page), page, plans.filter(p => p.page === page && p.shift).map(p => p.shift!), source.items, probe.getPage(page).getHeight())
  }
  for (;;) {
    const pages = [...new Set(plans.filter(p => p.shift).map(p => p.page))]
    let dropped = false
    for (const page of pages) {
      const shifts = plans.filter(p => p.page === page && p.shift).map(p => p.shift!)
      const res = planShifts(scanOf(page), page, shifts, skipOps(), source.items, probe.getPage(page).getHeight())
      if ('error' in res) {
        const victim = plans.filter(p => p.page === page && p.shift).sort((a, b) => b.shift!.order - a.shift!.order)[0]
        plans.splice(plans.indexOf(victim), 1)
        victim.reps.forEach(r => report(r, 'unfit', { detail: res.error, fuzzy: fuzzyOfSub.get(r) }))
        dropped = true
        break
      }
    }
    if (!dropped) break
  }

  // ---- 3. Render, verify, and fall back to the changes that verify one by one.
  const originalTokens = countTokens(source.items.flatMap(i => tokens(i.str)))

  const render = async (chosen: Plan[]) => {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    doc.registerFontkit(fontkit)
    const embedded = new Map<FontKind, PDFFont>()
    const byPage = new Map<number, Plan[]>()
    for (const p of chosen) byPage.set(p.page, [...(byPage.get(p.page) ?? []), p])
    const shifts = chosen.filter(p => p.shift).map(p => p.shift!)
    for (const [pageIndex, pagePlans] of byPage) {
      const page: PDFPage = doc.getPage(pageIndex)
      const scan = scanPage(doc, page)
      // Plans were made on another copy: match operators by stream and byte offset.
      const wanted = new Set(pagePlans.flatMap(p => p.ops.map(o => `${o.stream}@${o.operandStart}`)))
      const blanked = scan.ops.filter(o => wanted.has(`${o.stream}@${o.operandStart}`))
      const edits = new Map<string, StreamEdit[]>()
      const addEdits = (key: string, list: StreamEdit[]) => edits.set(key, [...(edits.get(key) ?? []), ...list])
      for (const op of blanked) addEdits(op.stream, blankEdits([op]))
      const pageShifts = shifts.filter(s => s.page === pageIndex)
      if (pageShifts.length) {
        const moved = planShifts(scan, pageIndex, pageShifts, new Set(blanked), source.items, page.getHeight())
        if ('error' in moved) throw new Error(moved.error)
        for (const [key, list] of moved.edits) addEdits(key, list)
      }
      const editedStreams = new Map<string, Uint8Array>()
      for (const [key, list] of edits) editedStreams.set(key, spliceStream(scan.streams.get(key)!.bytes, list))
      writeStreams(doc, page, editedStreams, scan.streams)
      shiftAnnotations(page, pageIndex, pageShifts)
      for (const p of pagePlans) {
        const own = p.shift
        const skip = (s: Shift) => s === own || (!!own && Math.abs(own.cut - s.cut) < 1 && own.order < s.order)
        for (const d0 of p.draws) {
          const d = { ...d0, y: d0.y - offsetAt(shifts, pageIndex, d0.x, d0.x + 1, d0.y + 0.75 * d0.size, skip) }
          if (d.reuse) { drawWithOwnFont(doc, page, d); continue }
          if (!embedded.has(d.font)) embedded.set(d.font, await doc.embedFont(fonts.get(d.font)!, EMBED_OPTIONS))
          page.drawText(d.text, { x: d.x, y: d.y, size: d.size, font: embedded.get(d.font)!, color: rgb(...d.color) })
        }
      }
    }
    return doc.save({ useObjectStreams: false })
  }

  const verify = async (out: Uint8Array, chosen: Plan[]) => {
    const { items } = await extractItems(deps.pdfjs, out)
    const expected = new Map(originalTokens)
    for (const p of chosen) {
      for (const t of tokens(p.oldText)) expected.set(t, (expected.get(t) ?? 0) - 1)
      for (const t of tokens(p.newText)) expected.set(t, (expected.get(t) ?? 0) + 1)
    }
    const actual = countTokens(items.flatMap(i => tokens(i.str)))
    const keys = new Set([...expected.keys(), ...actual.keys()])
    for (const key of keys) if ((expected.get(key) ?? 0) !== (actual.get(key) ?? 0)) return null
    return items
  }

  let chosen = plans
  let out = chosen.length ? await render(chosen) : null
  let items = out ? await verify(out, chosen) : null
  if (out && !items) {
    chosen = []
    for (const p of plans) {
      const trial = await render([...chosen, p])
      if (await verify(trial, [...chosen, p])) chosen.push(p)
      else p.reps.forEach(r => report(r, 'unverified', { detail: 'Không kiểm chứng được kết quả', fuzzy: fuzzyOfSub.get(r) }))
    }
    out = chosen.length ? await render(chosen) : null
    items = out ? await verify(out, chosen) : null
  }
  // Boxes for the preview: the drawn lines of applied changes, the old text (or the anchor) of the rest.
  const finalShifts = chosen.filter(p => p.shift).map(p => p.shift!)
  const planBox = (p: Plan): Box => {
    const own = p.shift
    const skip = (sh: Shift) => sh === own || (!!own && Math.abs(own.cut - sh.cut) < 1 && own.order < sh.order)
    const pageWidth = probe.getPage(p.page).getWidth()
    const ys = p.draws.map(d => d.y - offsetAt(finalShifts, p.page, d.x, d.x + 1, d.y + 0.75 * d.size, skip))
    const sizes = p.draws.map(d => d.size)
    const x0 = Math.min(...p.draws.map(d => d.x), ...p.ops.map(o => o.x0))
    const x1 = Math.min(pageWidth - 8, Math.max(...p.ops.map(o => o.x1), ...p.draws.map(d => d.x + 0.5 * d.size * d.text.length)))
    const size = Math.max(...sizes, 1)
    return { page: p.page, x0, x1, y0: Math.min(...ys) - 0.25 * size, y1: Math.max(...ys) + 0.9 * size }
  }
  const hitBoxes = (hit: Hit | undefined): Box[] => {
    if (!hit) return []
    const byLine = new Map<number, { x0: number; x1: number }>()
    for (const c of stream.slice(hit.s, hit.e + 1)) {
      if (c.item === null) continue
      const b = byLine.get(c.line)
      byLine.set(c.line, b ? { x0: Math.min(b.x0, c.x0), x1: Math.max(b.x1, c.x1) } : { x0: c.x0, x1: c.x1 })
    }
    return [...byLine].map(([li, b]) => {
      const l = lines[li]
      const o = offsetAt(finalShifts, l.page, b.x0, b.x1, l.y + 0.75 * l.size)
      return { page: l.page, x0: b.x0, x1: b.x1, y0: l.y - 0.25 * l.size - o, y1: l.y + 0.9 * l.size - o }
    })
  }
  const appliedBox = new Map<Replacement, Box>()
  for (const p of chosen) {
    const box = planBox(p)
    p.reps.forEach(r => appliedBox.set(r, box))
  }
  for (const p of chosen) p.reps.forEach(r => report(r, 'applied', { fuzzy: fuzzyOfSub.get(r) }))
  const sorted = reports.sort((a, b) => a[0] - b[0]).map(([, r]) => {
    const own = reps.find(x => x.path === r.path && x.kind === r.kind)
    const box = own && appliedBox.get(own)
    if (box && r.reason === 'applied') return { ...r, boxes: [box] }
    const where = locs.get(r.path)?.hit ?? (r.after ? locs.get(r.after)?.hit : undefined) ?? (r.before ? locs.get(r.before)?.hit : undefined)
    const candidates = r.candidates?.map(c => ({ ...c, box: hitBoxes({ s: c.s, e: c.e })[0] }))
    return { ...r, boxes: hitBoxes(where), ...(candidates ? { candidates } : {}) }
  })

  if (!out || !items) return { status: chosen.length ? 'failed' : 'nothing', reports: sorted, atsText: '', error: chosen.length ? 'mismatch' : undefined, similarity: sim }
  const atsText = buildLines(items).map((l: Line) => l.items.map(i => i.str).join(' ')).join('\n')
  return { status: 'ok', pdf: out, reports: sorted, atsText, similarity: sim }
}

/** Append "BT /F size Tf … [codes] TJ ET" using the font object already in the PDF. */
function drawWithOwnFont(doc: PDFDocument, page: PDFPage, d: Draw) {
  const reuse = d.reuse!
  const ref = PDFRef.of(reuse.ref[0], reuse.ref[1])
  const font = reusableFont(doc, ref)
  if (!font) throw new Error('font no longer reusable')
  const key = page.node.newFontDictionary('NSOrig', ref)
  const parts = PDFArray.withContext(doc.context)
  const hex = (codes: number[]) => codes.map(c => c.toString(16).padStart(font.twoByte ? 4 : 2, '0')).join('')
  let run: number[] = []
  const flush = () => { if (run.length) parts.push(PDFHexString.of(hex(run))); run = [] }
  for (const ch of d.text) {
    if (ch === ' ' && font.spaceCode === undefined) { flush(); parts.push(PDFNumber.of(-SPACE_EM * 1000)); continue }
    run.push(...font.encode(ch)!)
  }
  flush()
  page.pushOperators(
    pushGraphicsState(), beginText(),
    setFillingRgbColor(...d.color), setFontAndSize(key, d.size),
    setCharacterSpacing(reuse.tc), setWordSpacing(reuse.tw), setCharacterSqueeze(reuse.tz),
    setTextMatrix(1, 0, 0, 1, d.x, d.y),
    PDFOperator.of('TJ' as never, [parts]),
    endText(), popGraphicsState(),
  )
}

export { diffCv } from './diff'
