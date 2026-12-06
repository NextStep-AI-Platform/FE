/** Text normalization shared by matching and verification. */

const CHAR_MAP: Record<string, string> = {
  '–': '-', '—': '-', '−': '-', '‐': '-', '‑': '-',
  '‘': "'", '’': "'", '“': '"', '”': '"',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '\t': ' ', '\n': ' ', '\r': ' ',
}
const DROP = /[​-‍﻿­]/

/** Normalize one character (already NFC). Returns '' when the char should be ignored. */
export function normChar(ch: string): string {
  if (DROP.test(ch)) return ''
  return CHAR_MAP[ch] ?? ch
}

/** NFC + unified dashes/quotes/spaces, collapsed whitespace, trimmed. */
export function normText(s: string): string {
  let out = ''
  for (const ch of s.normalize('NFC')) {
    const c = normChar(ch)
    if (!c) continue
    if (c === ' ' && (out === '' || out.endsWith(' '))) continue
    out += c
  }
  return out.trim()
}

/** Leading list markers are drawn separately in most PDFs, so they are not part of a value. */
export const stripBullet = (s: string) => s.replace(/^\s*[•●▪◦‣∙·*\-–—]\s+/, '')

/** Letter/digit tokens (case-folded) used to compare page text as a multiset. */
export function tokens(s: string): string[] {
  return normText(s).toLocaleLowerCase('vi').match(/[\p{L}\p{N}]+/gu) ?? []
}

export function countTokens(list: string[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of list) m.set(t, (m.get(t) ?? 0) + 1)
  return m
}
