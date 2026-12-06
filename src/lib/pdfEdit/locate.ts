/**
 * Find where each text leaf of the original CV sits in the page text.
 *
 * A value like "Python" or "Data Engineer" often appears several times. Instead of matching each
 * leaf on its own, all leaves of a section are placed together: the chosen positions must follow
 * the CV's order and stay close together (longest increasing chain), and they prefer the region
 * under the section's heading. Text the parser rewrote slightly is found by a token-level fuzzy
 * match. What stays ambiguous is reported with its candidates, never guessed.
 */
import type { Leaf } from './diff'
import { normText, stripBullet } from './normalize'
import { findAll, type Line, type StreamChar } from './textLayer'

export interface Hit { s: number; e: number; fuzzy?: boolean }
export interface LeafLocation { hit?: Hit; candidates: Hit[] }

const FUZZY_MIN_TOKENS = 4
const FUZZY_MIN_SCORE = 0.9
const MAX_CANDIDATES = 40

const HEADINGS: Array<[section: string, re: RegExp]> = [
  ['summary', /^(tóm tắt|tóm tắt bản thân|giới thiệu|giới thiệu bản thân|mục tiêu|mục tiêu nghề nghiệp|summary|profile|about me|about|objective|career objective|professional summary)$/],
  ['experience', /^(kinh nghiệm|kinh nghiệm làm việc|quá trình làm việc|experience|work experience|professional experience|employment|employment history)$/],
  ['projects', /^(dự án|các dự án|dự án cá nhân|projects?|personal projects|academic projects|key projects)$/],
  ['education', /^(học vấn|trình độ học vấn|education|academic background)$/],
  ['skills', /^(kỹ năng|các kỹ năng|kỹ năng chuyên môn|skills|technical skills|core competencies|tech stack)$/],
  ['certifications', /^(chứng chỉ|chứng nhận|certifications?|certificates?|licenses)$/],
  ['awards', /^(giải thưởng|thành tích|danh hiệu|awards?|honors|achievements)$/],
  ['languages', /^(ngoại ngữ|ngôn ngữ|languages)$/],
]

/** Section a heading line names ("KINH NGHIỆM", "Skills:"…), if any. */
export function headingOf(text: string): string | undefined {
  const t = normText(text).replace(/[:：]\s*$/, '').toLocaleLowerCase('vi')
  return HEADINGS.find(([, re]) => re.test(t))?.[0]
}

/** Section heading regions as [start, end) stream ranges. */
export function headingRegions(stream: StreamChar[], lines: Line[]): Map<string, Array<[number, number]>> {
  const firstChar = new Map<number, number>()
  stream.forEach((c, i) => { if (c.item !== null && !firstChar.has(c.line)) firstChar.set(c.line, i) })
  const marks: Array<[string, number]> = []
  lines.forEach((line, li) => {
    const text = normText(line.items.map(i => i.str).join(' ')).replace(/[:：]\s*$/, '').toLocaleLowerCase('vi')
    const found = HEADINGS.find(([, re]) => re.test(text))
    const at = firstChar.get(li)
    if (found && at !== undefined) marks.push([found[0], at])
  })
  marks.sort((a, b) => a[1] - b[1])
  const out = new Map<string, Array<[number, number]>>()
  marks.forEach(([section, at], k) => {
    const end = k + 1 < marks.length ? marks[k + 1][1] : stream.length
    out.set(section, [...(out.get(section) ?? []), [at, end]])
  })
  return out
}

interface Tok { t: string; s: number; e: number }
function streamTokens(stream: StreamChar[]): Tok[] {
  const out: Tok[] = []
  let cur: Tok | null = null
  const word = /[\p{L}\p{N}]/u
  stream.forEach((c, i) => {
    if (word.test(c.ch)) {
      if (cur) { cur.t += c.ch; cur.e = i } else cur = { t: c.ch, s: i, e: i }
    } else if (cur) { out.push(cur); cur = null }
  })
  if (cur) out.push(cur)
  for (const t of out) t.t = t.t.toLocaleLowerCase('vi')
  return out
}

/** Token-level fuzzy match: windows whose LCS with the needle covers ≥ 90% of its tokens. */
export function fuzzyFind(toks: Tok[], needle: string): Hit[] {
  const want = normText(needle).toLocaleLowerCase('vi').match(/[\p{L}\p{N}]+/gu) ?? []
  const n = want.length
  if (n < FUZZY_MIN_TOKENS) return []
  const maxW = Math.ceil(n * 1.25) + 2
  const starts = new Set<number>()
  toks.forEach((tk, i) => { for (let k = 0; k < 3 && k < n; k++) if (tk.t === want[k]) starts.add(Math.max(0, i - k)) })
  const found: Array<Hit & { score: number }> = []
  for (const start of [...starts].sort((a, b) => a - b)) {
    const w = toks.slice(start, start + maxW)
    // LCS with the index of the first and last matched window token.
    const dp = Array.from({ length: n + 1 }, () => new Array<number>(w.length + 1).fill(0))
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= w.length; j++) dp[i][j] = want[i - 1] === w[j - 1].t ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
    const score = dp[n][w.length] / n
    if (score < FUZZY_MIN_SCORE) continue
    let i = n
    let j = w.length
    let first = -1
    let last = -1
    while (i > 0 && j > 0) {
      if (want[i - 1] === w[j - 1].t) { if (last === -1) last = j - 1; first = j - 1; i--; j-- }
      else if (dp[i - 1][j] >= dp[i][j - 1]) i--
      else j--
    }
    found.push({ s: w[first].s, e: w[last].e, fuzzy: true, score })
  }
  // Overlapping windows describe the same place: keep the best of each.
  found.sort((a, b) => b.score - a.score || a.s - b.s)
  const out: Hit[] = []
  for (const f of found) if (!out.some(o => f.s <= o.e && o.s <= f.e)) out.push({ s: f.s, e: f.e, fuzzy: true })
  return out.sort((a, b) => a.s - b.s)
}

const groupOf = (path: string) => {
  if (path.startsWith('personal.')) return path.replace(/\[\d+\]$/, '')
  if (path.startsWith('skills.')) return path.replace(/\[\d+\]$/, '')
  return path.replace(/[[.].*$/, '')
}
const sectionOf = (group: string) => (group === 'skills.languages' ? 'languages' : group.startsWith('skills.') ? 'skills' : group)
const GROUP_ORDER = ['personal.fullName', 'summary', 'experience', 'projects', 'education', 'certifications', 'awards',
  'skills.technical', 'skills.soft', 'skills.languages']

/** Choose one candidate per leaf so positions increase with the leaf order; most leaves, then tightest. */
function chain(cands: Hit[][]): Array<Hit | undefined> {
  type Node = { leaf: number; hit: Hit; count: number; gap: number; prev: number }
  const nodes: Node[] = []
  cands.forEach((list, leaf) => list.forEach(hit => nodes.push({ leaf, hit, count: 1, gap: 0, prev: -1 })))
  nodes.sort((a, b) => a.hit.s - b.hit.s || a.leaf - b.leaf)
  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < i; j++) {
      const p = nodes[j]
      const c = nodes[i]
      if (p.leaf >= c.leaf || p.hit.e >= c.hit.s) continue
      const count = p.count + 1
      const gap = p.gap + (c.hit.s - p.hit.e)
      if (count > c.count || (count === c.count && gap < c.gap)) { c.count = count; c.gap = gap; c.prev = j }
    }
  }
  const out: Array<Hit | undefined> = cands.map(() => undefined)
  if (!nodes.length) return out
  let best = 0
  nodes.forEach((n, i) => { if (n.count > nodes[best].count || (n.count === nodes[best].count && n.gap < nodes[best].gap)) best = i })
  for (let k = best; k !== -1; k = nodes[k].prev) out[nodes[k].leaf] = nodes[k].hit
  return out
}

export function locateLeaves(leaves: Leaf[], stream: StreamChar[], lines: Line[]): Map<string, LeafLocation> {
  const out = new Map<string, LeafLocation>()
  const toks = streamTokens(stream)
  const regions = headingRegions(stream, lines)
  const claimed: Hit[] = []
  const free = (h: Hit) => !claimed.some(c => h.s <= c.e && c.s <= h.e)
  const inRegion = (h: Hit, section: string) => (regions.get(section) ?? []).some(([a, b]) => h.s >= a && h.e < b)

  const groups = new Map<string, Leaf[]>()
  for (const leaf of leaves) {
    if (normText(leaf[1]).length < 2) continue
    const g = groupOf(leaf[0])
    groups.set(g, [...(groups.get(g) ?? []), leaf])
  }
  const order = [...groups.keys()].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a)
    const ib = GROUP_ORDER.indexOf(b)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })

  for (const group of order) {
    const list = groups.get(group)!
    const section = sectionOf(group)
    const cands = list.map(([, value]) => {
      const needle = stripBullet(normText(value))
      let hits: Hit[] = findAll(stream, needle).map(([s, e]) => ({ s, e }))
      if (!hits.length) hits = fuzzyFind(toks, needle)
      hits = hits.filter(free)
      const inside = hits.filter(h => inRegion(h, section))
      if (inside.length && regions.has(section)) hits = inside
      return hits.slice(0, MAX_CANDIDATES)
    })
    let picked: Array<Hit | undefined>
    if (group.startsWith('personal.') && group !== 'personal.fullName') {
      // Contact fields sit next to the name.
      const name = out.get('personal.fullName')?.hit
      picked = cands.map(hs => {
        if (hs.length === 1) return hs[0]
        if (!name || !hs.length) return undefined
        const dist = (h: Hit) => Math.min(Math.abs(h.s - name.e), Math.abs(name.s - h.e))
        const sorted = [...hs].sort((a, b) => dist(a) - dist(b))
        return dist(sorted[0]) * 2 < dist(sorted[1]) ? sorted[0] : undefined
      })
    } else if (list.length === 1) {
      picked = [cands[0].length === 1 ? cands[0][0] : undefined]
    } else {
      picked = chain(cands)
      // A leaf left out of the chain is still placed when exactly one candidate fits between its neighbours.
      picked = picked.map((hit, i) => {
        if (hit || !cands[i].length) return hit
        const prev = picked.slice(0, i).reverse().find(Boolean)
        const next = picked.slice(i + 1).find(Boolean)
        const fits = cands[i].filter(h => (!prev || h.s > prev.e) && (!next || h.e < next.s))
        return fits.length === 1 ? fits[0] : undefined
      })
      // Fields inside one entry (name, tech line, bullets) come in any order in real CVs: a leaf still
      // left out is placed when exactly one free candidate lies between the neighbouring entries.
      const entryOf = (i: number) => /^\w+\[\d+\]/.exec(list[i][0])?.[0] ?? list[i][0]
      picked = picked.map((hit, i) => {
        if (hit || !cands[i].length) return hit
        const prev = picked.slice(0, i).map((h, k) => (entryOf(k) !== entryOf(i) ? h : undefined)).reverse().find(Boolean)
        const next = picked.slice(i + 1).map((h, k) => (entryOf(i + 1 + k) !== entryOf(i) ? h : undefined)).find(Boolean)
        const taken = picked.filter((h): h is Hit => !!h)
        const fits = cands[i].filter(h => (!prev || h.s > prev.e) && (!next || h.e < next.s) && !taken.some(t => h.s <= t.e && t.s <= h.e))
        return fits.length === 1 ? fits[0] : undefined
      })
      // Within the chain, a leaf with several candidates must also be the only one between its neighbours.
      picked = picked.map((hit, i) => {
        if (!hit || cands[i].length < 2) return hit
        const prev = picked.slice(0, i).reverse().find(Boolean)
        const next = picked.slice(i + 1).find(Boolean)
        const fits = cands[i].filter(h => (!prev || h.s > prev.e) && (!next || h.e < next.s))
        if (fits.length === 1) return hit
        // Several fit: trust the chain only when it is anchored on both sides.
        return prev && next ? hit : (fits.length ? nearest(fits, prev, next) : undefined)
      })
    }
    list.forEach(([path], i) => {
      const hit = picked[i]
      if (hit) claimed.push(hit)
      out.set(path, { hit, candidates: cands[i] })
    })
  }
  return out
}

/** With an anchor on one side only, the candidate right next to it, if clearly the closest. */
function nearest(fits: Hit[], prev: Hit | undefined, next: Hit | undefined): Hit | undefined {
  if (!prev && !next) return undefined
  const dist = (h: Hit) => (prev ? h.s - prev.e : next!.s - h.e)
  const sorted = [...fits].sort((a, b) => dist(a) - dist(b))
  return sorted.length === 1 || dist(sorted[0]) * 3 < dist(sorted[1]) ? sorted[0] : undefined
}
