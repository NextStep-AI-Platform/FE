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
import { blankOperators, scanPage, writeStreams, type PageScan, type ShowOp } from './contentStream'
import { countTokens, tokens } from './normalize'
import { locateLeaves, type Hit } from './locate'
import { SPACE_EM, reusableFont, reusableWidth, type ReusableFont } from './fonts'
import { buildLines, buildStream, extractItems, type Line, type PdfjsLike, type StreamChar, type TextItem } from './textLayer'

/** Substitute fonts: metric-compatible ones for Arial/Helvetica, Times and Calibri, Noto otherwise. */
export type FontFamily = 'sans' | 'serif' | 'arimo' | 'tinos' | 'carlito'
export type FontKind = FontFamily | `${FontFamily}-bold`
export type Reason = 'applied' | 'not-found' | 'ambiguous' | 'unfit' | 'unsupported' | 'unverified'

/** A place in the PDF where an ambiguous value appears; `s` identifies it for `PdfEditOptions.picks`. */
export interface Candidate { s: number; page: number; context: string }

export interface ChangeReport extends Replacement {
  reason: Reason
  detail?: string
  /** The old text was found by a fuzzy match (the parsed CV differs slightly from the PDF). */
  fuzzy?: boolean
  candidates?: Candidate[]
}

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
interface Plan { reps: Replacement[]; page: number; ops: ShowOp[]; draws: Draw[]; oldText: string; newText: string }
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
  const candidatesOf = (hits: Hit[]): Candidate[] => hits.slice(0, 8).map(h => ({
    s: h.s, page: lines[lineOf(h.s)].page + 1,
    context: `${h.s > 40 ? '…' : ''}${textOf(stream, h.s - 40, h.e + 40).trim()}${h.e + 40 < stream.length - 1 ? '…' : ''}`,
  }))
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
  for (const rep of reps) {
    if (rep.kind === 'add') {
      const after = rep.after ? locs.get(rep.after)?.hit : undefined
      const before = rep.before ? locs.get(rep.before)?.hit : undefined
      if (!rep.list || (!after && !before)) { report(rep, 'unsupported', { detail: 'Mục mới chưa có chỗ trong file gốc' }); continue }
      const sibs = located(rep.list)
      const anchor = (after ?? before)!
      const at = sibs.findIndex(x => x.hit === anchor)
      const sep = (at > 0 ? separator(sibs[at - 1].hit, anchor) : null) ?? (at >= 0 && at + 1 < sibs.length ? separator(anchor, sibs[at + 1].hit) : null)
      if (!sep) { report(rep, 'unsupported', { detail: 'Cần chèn dòng mới' }); continue }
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
      if (g.s > k) rebuilt += textOf(stream, k, g.s - 1)
      rebuilt += g.text
      k = Math.max(k, g.e + 1)
    }
    if (k <= e) rebuilt += textOf(stream, k, e)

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
    const prefix = prefixStart < s ? textOf(stream, prefixStart, s - 1) : ''
    const suffix = suffixEnd > e ? textOf(stream, e + 1, suffixEnd) : ''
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
    const slots = segs.map((sg, i) => {
      const x = extent[i].ox0
      const nextStart = Math.min(...pageItems.filter(it => Math.abs(it.y - sg.line.y) < 0.4 * sg.line.size
        && it.x >= extent[i].ox1 - 0.5 && untouched(it)).map(it => it.x), Infinity)
      const right = Math.min(columnRight, nextStart - 0.3 * size, pageWidth - 0.5 * size)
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

    // The PDF's own font when it has every glyph (identical look), otherwise a substitute.
    const own: ReusableFont | null = reusableFont(probe, first.fontRef)
    const reuse = own && [...content].every(ch => ch === ' ' || own.encode(ch)) ? own : null
    const font = reuse ? null : await measurer(kind)
    const measure = (str: string, sz: number) => (reuse
      ? reusableWidth(reuse, str, sz, first.tc, first.tw, first.tz) ?? Infinity
      : font!.widthOfTextAtSize(str, sz))
    let laid: { lines: string[]; size: number } | null = null
    for (const factor of SHRINK) {
      const sz = size * factor
      const wrapped = content ? wrapText(content, slots.map(sl => sl.width), str => measure(str, sz)) : []
      if (wrapped) { laid = { lines: wrapped, size: sz }; break }
    }
    if (!laid) { fail('unfit'); continue }
    const reuseInfo = reuse && first.fontRef
      ? { ref: [first.fontRef.objectNumber, first.fontRef.generationNumber] as [number, number], tc: first.tc, tw: first.tw, tz: first.tz }
      : undefined
    const draws: Draw[] = laid.lines.map((text, i) => ({ x: slots[i].x, y: slots[i].y, text, size: laid!.size, font: kind, color: first.color, reuse: reuseInfo }))

    allOps.forEach(op => usedOps.add(op))
    plans.push({ reps: groupReps, page, ops: allOps, draws, oldText: textOf(stream, s, e), newText: rebuilt })
  }

  // ---- 3. Render, verify, and fall back to the changes that verify one by one.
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
      const editedStreams = new Map<string, Uint8Array>()
      for (const [key, info] of scan.streams) {
        const ops = scan.ops.filter(o => o.stream === key && wanted.has(`${o.stream}@${o.operandStart}`))
        if (ops.length) editedStreams.set(key, blankOperators(info.bytes, ops))
      }
      writeStreams(doc, page, editedStreams, scan.streams)
      for (const d of pagePlans.flatMap(p => p.draws)) {
        if (d.reuse) { drawWithOwnFont(doc, page, d); continue }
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
      for (const t of tokens(p.newText)) expected.set(t, (expected.get(t) ?? 0) + 1)
    }
    const actual = countTokens(items.flatMap(i => tokens(i.str)))
    const keys = new Set([...expected.keys(), ...actual.keys()])
    for (const key of keys) if ((expected.get(key) ?? 0) !== (actual.get(key) ?? 0)) return null
    return items
  }

  const fuzzyOf = new Map(kept.map(sub => [sub.rep, sub.fuzzy]))
  let chosen = plans
  let out = chosen.length ? await render(chosen) : null
  let items = out ? await verify(out, chosen) : null
  if (out && !items) {
    chosen = []
    for (const p of plans) {
      const trial = await render([...chosen, p])
      if (await verify(trial, [...chosen, p])) chosen.push(p)
      else p.reps.forEach(r => report(r, 'unverified', { detail: 'Không kiểm chứng được kết quả', fuzzy: fuzzyOf.get(r) }))
    }
    out = chosen.length ? await render(chosen) : null
    items = out ? await verify(out, chosen) : null
  }
  for (const p of chosen) p.reps.forEach(r => report(r, 'applied', { fuzzy: fuzzyOf.get(r) }))
  const sorted = reports.sort((a, b) => a[0] - b[0]).map(([, r]) => r)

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
