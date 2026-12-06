/** Unicode text with positions (from pdf.js), grouped into lines, with a searchable character stream. */
import { normChar } from './normalize'

export interface TextItem { page: number; str: string; x: number; y: number; w: number; size: number }

/** The subset of pdf.js we use; injected so the same code runs in the browser and in node tests. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean; disableFontFace?: boolean }): {
    promise: Promise<{
      numPages: number
      getPage(n: number): Promise<{
        getTextContent(): Promise<{ items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }>
      }>
    }>
    destroy(): Promise<void>
  }
}

export async function extractItems(pdfjs: PdfjsLike, bytes: Uint8Array): Promise<{ pages: number; items: TextItem[] }> {
  // pdf.js may transfer (detach) the buffer it is given, so always pass a copy.
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false, disableFontFace: true })
  const items: TextItem[] = []
  try {
    const doc = await task.promise
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      for (const it of content.items) {
        if (!it.str || !it.transform) continue
        const [a, b, c, d, e, f] = it.transform
        if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0) continue // rotated text is left untouched
        items.push({ page: p - 1, str: it.str.normalize('NFC'), x: e, y: f, w: it.width ?? 0, size: Math.abs(d) || it.height || 0 })
      }
    }
    return { pages: doc.numPages, items }
  } finally {
    await task.destroy()
  }
}

export interface Line { page: number; y: number; size: number; items: TextItem[] }

/**
 * Group items into horizontal runs (a big gap starts a new run, e.g. a right-aligned date or the
 * other column), then order runs in reading flow: each run is followed by the nearest run below it
 * that starts at about the same x. This keeps a paragraph's lines together in two-column layouts.
 */
export function buildLines(items: TextItem[]): Line[] {
  const out: Line[] = []
  const byPage = new Map<number, TextItem[]>()
  for (const it of items) byPage.set(it.page, [...(byPage.get(it.page) ?? []), it])
  for (const [page, list] of [...byPage].sort((a, b) => a[0] - b[0])) {
    const sorted = [...list].sort((a, b) => b.y - a.y || a.x - b.x)
    const rows: Line[] = []
    for (const it of sorted) {
      const row = rows.find(l => Math.abs(l.y - it.y) < Math.max(1, 0.35 * Math.min(l.size, it.size)))
      if (row) { row.items.push(it); row.size = Math.max(row.size, it.size) }
      else rows.push({ page, y: it.y, size: it.size, items: [it] })
    }
    const runs: Line[] = []
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x)
      let run: Line | null = null
      let end = -Infinity
      for (const it of row.items) {
        if (!run || it.x - end > 2.5 * Math.max(it.size, run.size)) {
          run = { page, y: row.y, size: it.size, items: [] }
          runs.push(run)
        }
        run.items.push(it)
        run.size = Math.max(run.size, it.size)
        end = Math.max(end, it.x + it.w)
      }
    }
    runs.sort((a, b) => b.y - a.y || a.items[0].x - b.items[0].x)
    const x0 = (r: Line) => r.items[0].x
    const next = new Map<Line, Line>()
    const hasPrev = new Set<Line>()
    for (const r of runs) {
      const tol = Math.max(1.5 * r.size, 12)
      const candidates = runs.filter(c => c !== r && !hasPrev.has(c) && c.y < r.y - 0.3 * r.size && c.y > r.y - 2.4 * Math.max(r.size, c.size)
        && Math.abs(x0(c) - x0(r)) < tol)
      if (!candidates.length) continue
      const best = candidates.reduce((a, b) => (b.y > a.y || (b.y === a.y && Math.abs(x0(b) - x0(r)) < Math.abs(x0(a) - x0(r))) ? b : a))
      next.set(r, best)
      hasPrev.add(best)
    }
    for (const r of runs) {
      if (hasPrev.has(r)) continue
      for (let cur: Line | undefined = r; cur; cur = next.get(cur)) out.push(cur)
    }
  }
  return out
}

/** One normalized character of the page text; virtual spaces have no item. */
export interface StreamChar {
  ch: string; line: number; item: number | null; x0: number; x1: number
  /** The character as drawn, when normalization changed it (an en dash, a curly quote). */
  raw?: string
}

/**
 * Lines are joined with a space; items on a line get a space between them only when there is
 * a visible gap. Characters keep an approximate x-range (proportional within the item).
 */
export function buildStream(lines: Line[]): StreamChar[] {
  const out: StreamChar[] = []
  const pushSpace = (line: number, x: number) => {
    if (out.length && out[out.length - 1].ch !== ' ') out.push({ ch: ' ', line, item: null, x0: x, x1: x })
  }
  lines.forEach((line, li) => {
    if (out.length) pushSpace(li, line.items[0]?.x ?? 0)
    let prevEnd: number | null = null
    line.items.forEach((it, ii) => {
      if (prevEnd !== null && it.x - prevEnd > 0.15 * it.size) pushSpace(li, it.x)
      const chars = [...it.str]
      const step = chars.length ? it.w / chars.length : 0
      chars.forEach((raw, k) => {
        const c = normChar(raw)
        if (!c) return
        if (c === ' ') { pushSpace(li, it.x + step * k); return }
        out.push({ ch: c, line: li, item: ii, x0: it.x + step * k, x1: it.x + step * (k + 1), ...(raw !== c ? { raw } : {}) })
      })
      prevEnd = it.x + it.w
    })
  })
  return out
}

/** Find `needle` (already normalized) in the stream. Falls back to a spaceless, case-folded match. */
export function findAll(stream: StreamChar[], needle: string): Array<[number, number]> {
  const exact = search(stream, needle, false)
  return exact.length ? exact : search(stream, needle, true)
}

function search(stream: StreamChar[], needle: string, loose: boolean): Array<[number, number]> {
  const fold = (s: string) => (loose ? s.toLocaleLowerCase('vi') : s)
  const idx: number[] = []
  let hay = ''
  stream.forEach((c, i) => {
    if (loose && c.ch === ' ') return
    hay += fold(c.ch)
    idx.push(i)
  })
  const target = fold(loose ? needle.replace(/\s+/g, '') : needle)
  if (!target) return []
  const found: Array<[number, number]> = []
  for (let at = hay.indexOf(target); at !== -1; at = hay.indexOf(target, at + 1)) {
    // Do not match inside a longer word (e.g. "Java" in "JavaScript").
    const startIdx = idx[at]
    const endIdx = idx[at + target.length - 1]
    const before = stream[startIdx - 1]?.ch ?? ' '
    const after = stream[endIdx + 1]?.ch ?? ' '
    const word = /[\p{L}\p{N}]/u
    if ((word.test(before) && word.test(stream[startIdx].ch)) || (word.test(after) && word.test(stream[endIdx].ch))) continue
    found.push([startIdx, endIdx])
  }
  return found
}
