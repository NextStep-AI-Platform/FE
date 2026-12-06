/**
 * Push the content below an edit down (or pull it up) within one column of one page.
 *
 * Text keeps its exact operators: a text-rise change (Ts) is inserted around each moved
 * operator. Graphics (rules, images, icons) are wrapped in a compensating "q … cm … Q", or their
 * whole q…Q group when it holds a clip. Anything that would be cut in half by the move (a
 * shape or clip crossing the cut, text in a shared form) stops the move instead of guessing.
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFPage } from 'pdf-lib'
import { mul, type GraphicItem, type Matrix, type PageScan, type ShowOp, type StreamEdit } from './contentStream'
import type { TextItem } from './textLayer'

export interface Shift {
  page: number
  /** Everything in the column with its top below this y moves. */
  cut: number
  /** Downward distance (negative pulls content up). */
  dy: number
  left: number
  right: number
  /** Creation order; with equal cuts, earlier shifts go above later ones. */
  order: number
}

const COLUMN_GAP = 6
const EDGE = 20

/** The text column around x, from the items at or below `cut` (gutters separate columns). */
export function columnAt(items: TextItem[], page: number, x: number, cut: number, size: number): [number, number] {
  const spans = items.filter(it => it.page === page && it.y < cut + size && it.w > 0)
    .map(it => [it.x, it.x + it.w] as [number, number]).sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s[0] <= last[1] + COLUMN_GAP) last[1] = Math.max(last[1], s[1])
    else merged.push([s[0], s[1]])
  }
  return merged.find(m => x >= m[0] - 1 && x <= m[1] + 1) ?? merged.reduce<[number, number]>(
    (best, m) => (Math.abs((m[0] + m[1]) / 2 - x) < Math.abs((best[0] + best[1]) / 2 - x) ? m : best), [x, x])
}

/** Lowest y content may reach on a page: above a footer (page number) if any, else a small margin. */
export function bottomLimit(items: TextItem[], page: number, pageHeight: number): number {
  const footer = items.filter(it => it.page === page && it.y < 0.07 * pageHeight && it.str.trim().length <= 15)
  return footer.length ? Math.max(...footer.map(it => it.y + it.size)) + 6 : 28
}

/**
 * Widen each shift's column over graphics below the cut that stick out into empty space (a heading
 * rule across the page when the text column is narrower, an icon at the right edge), as long as
 * the widened part holds no text of another column. Mutates the shifts.
 */
export function widenColumns(scan: PageScan, page: number, shifts: Shift[], items: TextItem[], pageHeight: number) {
  for (const s of shifts) {
    if (s.page !== page) continue
    const text = items.filter(it => it.page === page && it.y < s.cut + it.size && it.w > 0 && it.str.trim())
    const free = (l: number, r: number) => !text.some(it => it.x + it.w > l + 0.5 && it.x < r - 0.5)
    for (let changed = true; changed;) {
      changed = false
      for (const g of scan.graphics) {
        if (g.kind === 'shading' || g.y1 >= s.cut || g.y1 - g.y0 > 0.5 * pageHeight) continue
        if (g.x1 < s.left - 1 || g.x0 > s.right + 1 + COLUMN_GAP) continue
        if (g.x0 < s.left - 1 && free(g.x0, s.left)) { s.left = g.x0; changed = true }
        if (g.x1 > s.right + 1 && free(s.right, g.x1)) { s.right = g.x1; changed = true }
      }
    }
  }
}

const inColumn =(x0: number, x1: number, s: Shift) => x1 > s.left - 1 && x0 < s.right + 1

/** Total downward move for something whose top is at y in [x0, x1]. */
export function offsetAt(shifts: Shift[], page: number, x0: number, x1: number, top: number, skip?: (s: Shift) => boolean): number {
  let dy = 0
  for (const s of shifts) if (s.page === page && top < s.cut && inColumn(x0, x1, s) && !skip?.(s)) dy += s.dy
  return dy
}

const invert = (m: Matrix): Matrix => {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}
const fmt = (n: number) => (Math.abs(n) < 1e-9 ? '0' : Number(n.toFixed(6)).toString())

/** "cm" operand that moves by -dy in page space when the current transformation is `ctm`. */
function moveMatrix(ctm: Matrix, dy: number): string {
  const m = mul(mul(ctm, [1, 0, 0, 1, 0, -dy]), invert(ctm))
  return m.map(fmt).join(' ')
}

export type ShiftPlan = { edits: Map<string, StreamEdit[]> } | { error: string }

/**
 * Stream edits that apply the page's shifts. `skip` holds ops that are blanked and redrawn
 * elsewhere, so they need not move.
 */
export function planShifts(scan: PageScan, page: number, shifts: Shift[], skip: Set<ShowOp>, items: TextItem[], pageHeight: number): ShiftPlan {
  const mine = shifts.filter(s => s.page === page && s.dy !== 0)
  const edits = new Map<string, StreamEdit[]>()
  if (!mine.length) return { edits }
  const add = (stream: string, e: StreamEdit) => edits.set(stream, [...(edits.get(stream) ?? []), e])
  const lowest = bottomLimit(items, page, pageHeight)

  // Free space: the lowest moved content must stay above the bottom limit.
  for (const s of mine) {
    const below = items.filter(it => it.page === page && it.y < s.cut && inColumn(it.x, it.x + it.w, s) && it.y > lowest - 1)
    if (!below.length) continue
    const minY = Math.min(...below.map(it => it.y - 0.25 * it.size))
    const total = offsetAt(mine, page, s.left, s.right, minY)
    if (minY - total < lowest) return { error: 'Không đủ chỗ trống ở cuối trang' }
  }

  const textTop = (op: ShowOp) => op.y0 + 0.75 * op.size
  const opOffset = (op: ShowOp) => offsetAt(mine, page, op.x0, op.x1, textTop(op))
  const isFooter = (y: number) => y < lowest - 1
  for (const op of scan.ops) {
    if (op.invisible || skip.has(op) || isFooter(op.y0)) continue
    for (const s of mine) {
      const crosses = op.y0 < s.cut && ((op.x0 < s.left - 1 && op.x1 > s.left + 1) || (op.x0 < s.right - 1 && op.x1 > s.right + 1))
      if (crosses && op.x1 - op.x0 > 2) return { error: 'Chữ nằm vắt qua hai cột' }
    }
  }

  // Graphics: classify each against the moved region.
  const bandBottom = lowest
  const graphicOffset = new Map<GraphicItem, number>()
  for (const g of scan.graphics) {
    let moves = false
    for (const s of mine) {
      if (g.x1 < s.left - 1 || g.x0 > s.right + 1) continue // other column
      const background = g.x0 <= s.left + 5 && g.x1 >= s.right - 5 && g.y0 <= bandBottom + 1 && g.y1 >= s.cut - 1
      if (background || g.kind === 'shading') continue
      if (g.y1 < s.cut) {
        if (g.x0 < s.left - EDGE || g.x1 > s.right + EDGE) return { error: 'Hình vẽ rộng hơn cột cần dời' }
        moves = true
      } else if (g.y0 < s.cut) return { error: 'Hình vẽ nằm vắt qua chỗ cần dời' }
    }
    if (moves) {
      const o = offsetAt(mine, page, g.x0, g.x1, g.y1)
      if (o !== 0) graphicOffset.set(g, o)
    }
  }

  // Wrap each moved graphic (or the q…Q group that holds its clip) once.
  const groupOf = (i: number) => scan.groups[i]
  const descends = (group: number, ancestor: number) => {
    for (let g = group; g !== -1; g = groupOf(g).parent) if (g === ancestor) return true
    return false
  }
  const wrappedGroups = new Map<number, number>()
  const wrappedItems = new Map<GraphicItem, number>()
  for (const [g, o] of graphicOffset) {
    let wrapper = g.kind === 'clip' ? g.group : -2 // -2: the item itself
    for (let a = g.group; a !== -1; a = groupOf(a).parent) {
      const clipHere = scan.graphics.some(x => x.group === a && x.kind === 'clip' && graphicOffset.has(x))
      if (clipHere) wrapper = a
    }
    if (wrapper === -1) return { error: 'Vùng cắt (clip) không có nhóm q…Q' }
    if (wrapper === -2) { wrappedItems.set(g, o); continue }
    const grp = groupOf(wrapper)
    if (grp.insideText) return { error: 'Cấu trúc nội dung chưa hỗ trợ' }
    const members = scan.graphics.filter(x => descends(x.group, wrapper))
    if (members.some(x => (graphicOffset.get(x) ?? 0) !== o && x.kind !== 'clip')) return { error: 'Nhóm hình vẽ bị cắt ngang' }
    const memberOps = scan.ops.filter((op, i) => descends(scan.opGroups[i], wrapper))
    if (memberOps.some(op => !skip.has(op) && opOffset(op) !== o)) return { error: 'Nhóm hình vẽ bị cắt ngang' }
    wrappedGroups.set(wrapper, o)
  }
  // Items inside a wrapped group move with it.
  for (const g of [...wrappedItems.keys()]) {
    if ([...wrappedGroups.keys()].some(w => descends(g.group, w))) wrappedItems.delete(g)
  }
  for (const [gi, o] of wrappedGroups) {
    if ([...wrappedGroups.keys()].some(w => w !== gi && descends(groupOf(gi).parent, w))) continue // an outer group already moves it
    const grp = groupOf(gi)
    add(grp.stream, { start: grp.start, end: grp.start, text: `q ${moveMatrix(grp.ctm, o)} cm ` })
    add(grp.stream, { start: grp.end, end: grp.end, text: ' Q' })
  }
  for (const [g, o] of wrappedItems) {
    add(g.stream, { start: g.start, end: g.start, text: `q ${moveMatrix(g.ctm, o)} cm ` })
    add(g.stream, { start: g.end, end: g.end, text: ' Q' })
  }

  // Text: a rise change around each moved operator (unless its group moves as a whole).
  scan.ops.forEach((op, i) => {
    if (op.invisible || skip.has(op) || isFooter(op.y0)) return
    const o = opOffset(op)
    if (!o) return
    if ([...wrappedGroups.keys()].some(w => descends(scan.opGroups[i], w))) return
    if (!op.riseScale) return
    if ((scan.streams.get(op.stream)?.uses ?? 1) > 1) { edits.set('__error__', []); return }
    add(op.stream, { start: op.opStart, end: op.opStart, text: `${fmt(op.rise - o / op.riseScale)} Ts ` })
    add(op.stream, { start: op.opEnd, end: op.opEnd, text: ` ${fmt(op.rise)} Ts` })
  })
  if (edits.has('__error__')) return { error: 'Nội dung nằm trong khối dùng chung' }
  return { edits }
}

/** Move link annotations together with the content. */
export function shiftAnnotations(page: PDFPage, pageIndex: number, shifts: Shift[]) {
  const annots = page.node.Annots()
  if (!(annots instanceof PDFArray)) return
  for (let k = 0; k < annots.size(); k++) {
    const a = annots.lookup(k)
    if (!(a instanceof PDFDict)) continue
    const rect = a.lookup(PDFName.of('Rect'))
    if (!(rect instanceof PDFArray) || rect.size() !== 4) continue
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map(i => (rect.lookup(i) as PDFNumber).asNumber())
    const o = offsetAt(shifts, pageIndex, Math.min(x0, x1), Math.max(x0, x1), Math.max(y0, y1))
    if (!o) continue
    a.set(PDFName.of('Rect'), page.doc.context.obj([x0, y0 - o, x1, y1 - o]))
  }
}

/**
 * Right edge available to a line starting at x (baseline y): the text column, widened to the
 * section's heading rule above when the rule is wider and nothing but the odd short item (a
 * right-aligned date) sits in the extra width between the rule and the line.
 */
export function lineRightAt(items: TextItem[], graphics: GraphicItem[], page: number, x: number, y: number, size: number, base: number): number {
  const r = Math.max(base, columnAt(items, page, x, y + size, size)[1])
  const rule = graphics
    .filter(g => g.kind === 'path' && g.y1 - g.y0 < 3 && g.y0 > y && g.y0 - y < 250 && g.x0 <= x + 1 && g.x1 > r + COLUMN_GAP)
    .sort((a, b) => a.y0 - b.y0)[0]
  if (!rule) return r
  const between = items.filter(it => it.page === page && it.y > y - 0.5 * size && it.y < rule.y0
    && it.x + it.w > r + COLUMN_GAP && it.x < rule.x1 && it.str.trim())
  if (between.length > 2 || between.some(it => it.str.trim().length > 20)) return r
  return Math.max(r, rule.x1)
}
