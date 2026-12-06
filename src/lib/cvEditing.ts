/** Pure helpers for the CV editors (builder + improved CV tab). No React, so they are unit-tested in node. */

// ── Undo / redo history ─────────────────────────────────────────────────────
export const HISTORY_LIMIT = 50

export interface History<T> { past: T[]; present: T; future: T[] }

export const initHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] })

/** Record a new state. `merge` replaces the present (typing bursts) instead of adding an undo step. */
export function pushHistory<T>(h: History<T>, next: T, merge = false, limit = HISTORY_LIMIT): History<T> {
  if (Object.is(next, h.present)) return h
  if (merge && h.past.length) return { past: h.past, present: next, future: [] }
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] }
}

export function undoHistory<T>(h: History<T>): History<T> {
  if (!h.past.length) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (!h.future.length) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
}

// ── Stable keys for editable lists ──────────────────────────────────────────
let keySeq = 0
export const newKey = () => `k${++keySeq}`

/** Keep one key per item; rebuild only when the list length changed from outside (undo, reset). */
export const syncKeys = (keys: string[], length: number): string[] =>
  keys.length === length ? keys : Array.from({ length }, (_, i) => keys[i] ?? newKey())

export const removeKeyAt = (keys: string[], i: number) => keys.filter((_, j) => j !== i)

export function moveKey(keys: string[], i: number, dir: -1 | 1): string[] {
  const j = i + dir
  if (j < 0 || j >= keys.length) return keys
  const next = [...keys]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

// ── Skills ──────────────────────────────────────────────────────────────────
/** Move a self-rating to the renamed skill so editing a chip keeps its level. */
export function renameSkillLevel(levels: Record<string, number> | undefined, from: string, to: string): Record<string, number> {
  const next = { ...(levels ?? {}) }
  if (from !== to && from in next) {
    if (!(to in next)) next[to] = next[from]
    delete next[from]
  }
  return next
}

/** Drop ratings of skills that no longer exist in any list. */
export function pruneLevels(levels: Record<string, number> | undefined, skills: string[]): Record<string, number> {
  const keep = new Set(skills)
  return Object.fromEntries(Object.entries(levels ?? {}).filter(([name]) => keep.has(name)))
}

// ── Soft contact validation (warn only, never block) ────────────────────────
export const emailWarning = (v: string) =>
  v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? 'Email có vẻ chưa đúng định dạng' : ''

export const phoneWarning = (v: string) =>
  v.trim() && !/^\+?[\d\s.\-()]{8,20}$/.test(v.trim()) ? 'Số điện thoại có vẻ chưa đúng' : ''

// ── Suggestion guard ────────────────────────────────────────────────────────
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * True when the field was changed by hand: its current value is neither the original
 * nor any value a suggestion has written there. Accept/Reject then asks before overwriting.
 */
export const hasManualEdit = (current: unknown, original: unknown, written: unknown[]) =>
  !same(current, original) && !written.some(v => same(current, v))
