import type { CvStructured } from '../../types/cvStructured'
import { normText } from './normalize'

export type ReplacementKind = 'replace' | 'delete' | 'add'

export interface Replacement {
  path: string
  kind: ReplacementKind
  /** Text in the original CV (empty for 'add'). */
  old: string
  /** Text to write (empty for 'delete'). */
  next: string
}

type Leaf = [path: string, value: string]

const STRING_KEYS: Record<string, string[]> = {
  personal: ['fullName', 'title', 'email', 'phone', 'location'],
  experience: ['role', 'company', 'start', 'end'],
  projects: ['name', 'role'],
  education: ['school', 'degree', 'major', 'start', 'end', 'gpa'],
  certifications: ['name', 'issuer', 'year'],
  awards: ['title', 'year', 'description'],
}
const LIST_KEYS: Record<string, string[]> = { experience: ['bullets'], projects: ['tech', 'bullets'] }

/** Every visible text leaf of a CV, in a stable order. Photo, levels and the "current" flag are layout-only. */
function leaves(cv: CvStructured): Leaf[] {
  const out: Leaf[] = []
  for (const k of STRING_KEYS.personal) out.push([`personal.${k}`, cv.personal[k as keyof typeof cv.personal] as string ?? ''])
  cv.personal.links.forEach((v, i) => out.push([`personal.links[${i}]`, v]))
  out.push(['summary', cv.summary])
  for (const section of ['experience', 'projects', 'education', 'certifications', 'awards'] as const) {
    ;(cv[section] as unknown as Record<string, unknown>[]).forEach((item, i) => {
      for (const k of STRING_KEYS[section]) out.push([`${section}[${i}].${k}`, String(item[k] ?? '')])
      for (const k of LIST_KEYS[section] ?? []) {
        ;((item[k] as string[]) ?? []).forEach((v, j) => out.push([`${section}[${i}].${k}[${j}]`, v]))
      }
    })
  }
  for (const k of ['technical', 'soft', 'languages'] as const) {
    cv.skills[k].forEach((v, j) => out.push([`skills.${k}[${j}]`, v]))
  }
  return out
}

/** All visible text of a CV, used to check that a chosen PDF is the analysed one. */
export function cvText(cv: CvStructured): string {
  return leaves(cv).map(([, v]) => v).join(' ')
}

/**
 * Field-level differences between the original CV (as parsed from the PDF) and the edited CV.
 * Items are compared by position: a changed bullet is a 'replace', an extra one an 'add'.
 */
export function diffCv(original: CvStructured, edited: CvStructured): Replacement[] {
  const before = new Map(leaves(original))
  const after = new Map(leaves(edited))
  const out: Replacement[] = []
  for (const [path, value] of before) {
    const old = normText(value)
    const next = normText(after.get(path) ?? '')
    if (old === next) continue
    if (!old) out.push({ path, kind: 'add', old: '', next })
    else out.push({ path, kind: next ? 'replace' : 'delete', old, next })
  }
  for (const [path, value] of after) {
    if (before.has(path)) continue
    const next = normText(value)
    if (next) out.push({ path, kind: 'add', old: '', next })
  }
  return out
}
