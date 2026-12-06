import type { CvStructured } from '../../types/cvStructured'
import { normText, tokens } from './normalize'

export type ReplacementKind = 'replace' | 'delete' | 'add'

export interface Replacement {
  /** Path in the original CV ('replace' / 'delete') or in the edited CV ('add'). */
  path: string
  kind: ReplacementKind
  /** Text in the original CV (empty for 'add'). */
  old: string
  /** Text to write (empty for 'delete'). */
  next: string
  /** For list items: the list path, e.g. "skills.technical" or "experience[0].bullets". */
  list?: string
  /** For 'add' to a list: original paths of the surviving neighbours it goes between. */
  after?: string
  before?: string
}

export type Leaf = [path: string, value: string]

const STRING_KEYS: Record<string, string[]> = {
  personal: ['fullName', 'title', 'email', 'phone', 'location'],
  experience: ['role', 'company', 'start', 'end'],
  projects: ['name', 'role'],
  education: ['school', 'degree', 'major', 'start', 'end', 'gpa'],
  certifications: ['name', 'issuer', 'year'],
  awards: ['title', 'year', 'description'],
}
const LIST_KEYS: Record<string, string[]> = { experience: ['bullets'], projects: ['tech', 'bullets'] }

/** Scalar leaves and string lists of a CV, in reading order of the structure. */
function walk(cv: CvStructured): { scalars: Leaf[]; lists: Array<[path: string, items: string[]]> } {
  const scalars: Leaf[] = []
  const lists: Array<[string, string[]]> = []
  for (const k of STRING_KEYS.personal) scalars.push([`personal.${k}`, cv.personal[k as keyof typeof cv.personal] as string ?? ''])
  lists.push(['personal.links', cv.personal.links])
  scalars.push(['summary', cv.summary])
  for (const section of ['experience', 'projects', 'education', 'certifications', 'awards'] as const) {
    ;(cv[section] as unknown as Record<string, unknown>[]).forEach((item, i) => {
      for (const k of STRING_KEYS[section]) scalars.push([`${section}[${i}].${k}`, String(item[k] ?? '')])
      for (const k of LIST_KEYS[section] ?? []) lists.push([`${section}[${i}].${k}`, (item[k] as string[]) ?? []])
    })
  }
  for (const k of ['technical', 'soft', 'languages'] as const) lists.push([`skills.${k}`, cv.skills[k]])
  return { scalars, lists }
}

/** Every visible text leaf of a CV, in a stable order. Photo, levels and the "current" flag are layout-only. */
export function cvLeaves(cv: CvStructured): Leaf[] {
  const { scalars, lists } = walk(cv)
  const out: Leaf[] = []
  const listItems = (path: string) => (lists.find(l => l[0] === path)?.[1] ?? []).map((v, j): Leaf => [`${path}[${j}]`, v])
  for (const leaf of scalars) {
    out.push(leaf)
    if (leaf[0] === 'personal.location') out.push(...listItems('personal.links'))
    const m = /^(experience|projects)\[(\d+)\]\.(end|role)$/.exec(leaf[0])
    if (m && ((m[1] === 'experience' && m[3] === 'end') || (m[1] === 'projects' && m[3] === 'role'))) {
      for (const k of LIST_KEYS[m[1]]) out.push(...listItems(`${m[1]}[${m[2]}].${k}`))
    }
  }
  for (const k of ['technical', 'soft', 'languages']) out.push(...listItems(`skills.${k}`))
  return out
}

/** All visible text of a CV, used to check that a chosen PDF is the analysed one. */
export function cvText(cv: CvStructured): string {
  return cvLeaves(cv).map(([, v]) => v).join(' ')
}

/** Share of tokens two strings have in common (0..1), relative to the longer one. */
export function tokenSimilarity(a: string, b: string): number {
  const ta = tokens(a)
  const tb = tokens(b)
  if (!ta.length || !tb.length) return 0
  const pool = new Map<string, number>()
  for (const t of ta) pool.set(t, (pool.get(t) ?? 0) + 1)
  let common = 0
  for (const t of tb) { const n = pool.get(t) ?? 0; if (n > 0) { common++; pool.set(t, n - 1) } }
  return common / Math.max(ta.length, tb.length)
}

export type ListOp =
  | { op: 'keep'; a: number; b: number }
  | { op: 'replace'; a: number; b: number }
  | { op: 'delete'; a: number }
  | { op: 'insert'; b: number }

/**
 * Align two lists of strings: equal items (after normalization) are matched by LCS, so an item
 * inserted in the middle does not turn every later item into a change. Between matches, items
 * are paired as replacements (positionally when the counts agree, otherwise by similarity).
 */
export function alignLists(a: string[], b: string[]): ListOp[] {
  const na = a.map(normText)
  const nb = b.map(normText)
  const n = na.length
  const m = nb.length
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) dp[i][j] = na[i] === nb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  }
  const out: ListOp[] = []
  let ga: number[] = []
  let gb: number[] = []
  const flush = () => {
    if (ga.length === gb.length) ga.forEach((ai, k) => out.push({ op: 'replace', a: ai, b: gb[k] }))
    else {
      // Pair the most similar items in order; the rest are deletions / insertions.
      const pairOf = new Map<number, number>()
      let from = 0
      for (const ai of ga) {
        let best = -1
        let bestScore = 0.3
        for (let k = from; k < gb.length; k++) {
          const s = tokenSimilarity(a[ai], b[gb[k]])
          if (s > bestScore) { bestScore = s; best = k }
        }
        if (best >= 0) { pairOf.set(ai, best); from = best + 1 }
      }
      let k = 0
      for (const ai of ga) {
        const pk = pairOf.get(ai)
        if (pk === undefined) { out.push({ op: 'delete', a: ai }); continue }
        for (; k < pk; k++) out.push({ op: 'insert', b: gb[k] })
        out.push({ op: 'replace', a: ai, b: gb[pk] })
        k = pk + 1
      }
      for (; k < gb.length; k++) out.push({ op: 'insert', b: gb[k] })
    }
    ga = []
    gb = []
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && na[i] === nb[j]) { flush(); out.push({ op: 'keep', a: i, b: j }); i++; j++ }
    else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { gb.push(j); j++ }
    else { ga.push(i); i++ }
  }
  flush()
  return out
}

function diffList(list: string, a: string[], b: string[]): Replacement[] {
  const ops = alignLists(a, b)
  const survivor = (from: number, step: 1 | -1) => {
    for (let x = from + step; x >= 0 && x < ops.length; x += step) {
      const o = ops[x]
      if ((o.op === 'keep' || o.op === 'replace') && normText(a[o.a])) return `${list}[${o.a}]`
    }
    return undefined
  }
  const out: Replacement[] = []
  ops.forEach((o, k) => {
    if (o.op === 'keep') return
    if (o.op === 'replace') {
      const old = normText(a[o.a])
      const next = normText(b[o.b])
      if (old === next) return
      if (!old) out.push({ path: `${list}[${o.a}]`, kind: 'add', old: '', next, list, after: survivor(k, -1), before: survivor(k, 1) })
      else out.push({ path: `${list}[${o.a}]`, kind: next ? 'replace' : 'delete', old, next, list })
    } else if (o.op === 'delete') {
      const old = normText(a[o.a])
      if (old) out.push({ path: `${list}[${o.a}]`, kind: 'delete', old, next: '', list })
    } else {
      const next = normText(b[o.b])
      if (next) out.push({ path: `${list}[${o.b}]`, kind: 'add', old: '', next, list, after: survivor(k, -1), before: survivor(k, 1) })
    }
  })
  return out
}

/**
 * Field-level differences between the original CV (as parsed from the PDF) and the edited CV.
 * Scalar fields are compared by path; lists are aligned (`alignLists`) so insertions and
 * deletions are found as such, with the surviving neighbours recorded for placement.
 */
export function diffCv(original: CvStructured, edited: CvStructured): Replacement[] {
  const A = walk(original)
  const B = walk(edited)
  const out: Replacement[] = []
  const afterScalars = new Map(B.scalars)
  const beforePaths = new Set(A.scalars.map(([p]) => p))
  for (const [path, value] of A.scalars) {
    const old = normText(value)
    const next = normText(afterScalars.get(path) ?? '')
    if (old === next) continue
    if (!old) out.push({ path, kind: 'add', old: '', next })
    else out.push({ path, kind: next ? 'replace' : 'delete', old, next })
  }
  for (const [path, value] of B.scalars) {
    const next = normText(value)
    if (!beforePaths.has(path) && next) out.push({ path, kind: 'add', old: '', next })
  }
  const listsA = new Map(A.lists)
  const seen = new Set<string>()
  const listsB = new Map(B.lists)
  for (const [path] of [...A.lists, ...B.lists]) {
    if (seen.has(path)) continue
    seen.add(path)
    out.push(...diffList(path, listsA.get(path) ?? [], listsB.get(path) ?? []))
  }
  // Keep the order of the structure (scalars and lists interleaved) for stable reports.
  const order = new Map<string, number>()
  cvLeaves(edited).forEach(([p], i) => order.set(p, i))
  cvLeaves(original).forEach(([p], i) => order.set(p, i))
  return out.sort((x, y) => (order.get(x.path) ?? 1e9) - (order.get(y.path) ?? 1e9))
}
