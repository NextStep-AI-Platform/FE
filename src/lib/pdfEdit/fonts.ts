/**
 * Draw new text with the CV's own embedded font when it already holds every glyph needed, so the
 * edit is visually identical to the original. Codes come from the font's ToUnicode map (or
 * WinAnsi for simple fonts without one); widths from /Widths, /W.
 */
import { Encodings } from '@pdf-lib/standard-fonts'
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream, type PDFDocument, type PDFRef } from 'pdf-lib'
import { readFont } from './contentStream'

export interface ReusableFont {
  twoByte: boolean
  /** Codes for the text, or null when a character has no glyph in this font. */
  encode(text: string): number[] | null
  /** Advance of one code in font units / 1000. */
  width(code: number): number
  /** Code of the space glyph, if the font has one. */
  spaceCode?: number
}

/** Parse a ToUnicode CMap into code → text. */
export function parseToUnicode(cmap: string): Map<number, string> {
  const out = new Map<number, string>()
  const hexText = (h: string) => {
    let s = ''
    for (let k = 0; k + 3 < h.length; k += 4) s += String.fromCharCode(parseInt(h.substr(k, 4), 16))
    return s
  }
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) out.set(parseInt(m[1], 16), hexText(m[2]))
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1], 16)
      const hi = parseInt(m[2], 16)
      if (hi - lo > 0xffff) continue
      if (m[3].startsWith('[')) {
        const items = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => hexText(x[1]))
        items.forEach((t, k) => { if (lo + k <= hi) out.set(lo + k, t) })
      } else {
        const base = m[3].slice(1, -1)
        const head = base.slice(0, -4)
        const last = parseInt(base.slice(-4) || '0', 16)
        for (let c = lo; c <= hi; c++) out.set(c, hexText(head + (last + c - lo).toString(16).padStart(4, '0')))
      }
    }
  }
  return out
}

const cache = new WeakMap<PDFDocument, Map<string, ReusableFont | null>>()

export function reusableFont(doc: PDFDocument, ref: PDFRef | undefined): ReusableFont | null {
  if (!ref) return null
  const byRef = cache.get(doc) ?? new Map<string, ReusableFont | null>()
  cache.set(doc, byRef)
  const key = ref.toString()
  if (!byRef.has(key)) byRef.set(key, build(doc, ref))
  return byRef.get(key)!
}

function build(doc: PDFDocument, ref: PDFRef): ReusableFont | null {
  const dict = doc.context.lookup(ref)
  if (!(dict instanceof PDFDict)) return null
  const subtype = dict.lookup(PDFName.of('Subtype'))?.toString()
  if (subtype === '/Type3') return null
  let info
  try { info = readFont(dict) } catch { return null }
  if (info.approximate || info.vertical) return null

  const byChar = new Map<string, number>()
  const tu = dict.lookup(PDFName.of('ToUnicode'))
  if (tu instanceof PDFRawStream) {
    let text = ''
    try { text = new TextDecoder('latin1').decode(decodePDFRawStream(tu).decode()) } catch { return null }
    for (const [code, str] of parseToUnicode(text)) {
      const ch = str.normalize('NFC')
      if ([...ch].length === 1 && !byChar.has(ch)) byChar.set(ch, code)
    }
  } else if (!info.twoByte) {
    const enc = dict.lookup(PDFName.of('Encoding'))?.toString()
    if (enc && enc !== '/WinAnsiEncoding') return null
    for (const cp of Encodings.WinAnsi.supportedCodePoints) {
      const { code } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp)
      byChar.set(String.fromCodePoint(cp), code)
    }
  } else return null
  if (!byChar.size) return null

  // A glyph is usable only if the font gives it a real width (subset fonts drop unused glyphs).
  const usable = (code: number, ch: string) => ch === ' ' || info.width(code) > 0
  const spaceCode = byChar.get(' ')
  return {
    twoByte: info.twoByte,
    width: code => info.width(code),
    spaceCode: spaceCode !== undefined && usable(spaceCode, ' ') ? spaceCode : undefined,
    encode(text) {
      const out: number[] = []
      for (const ch of text.normalize('NFC')) {
        const code = byChar.get(ch)
        if (code === undefined || !usable(code, ch)) return null
        out.push(code)
      }
      return out
    },
  }
}

/** Width of a string drawn with a reusable font (same rules as the content-stream interpreter). */
export function reusableWidth(font: ReusableFont, text: string, size: number, tc: number, tw: number, tz: number): number | null {
  let w = 0
  for (const ch of text) {
    if (ch === ' ' && font.spaceCode === undefined) { w += SPACE_EM * size * (tz / 100); continue }
    const codes = font.encode(ch)
    if (!codes) return null
    const isSpace = !font.twoByte && codes[0] === 32
    w += (font.width(codes[0]) * size + tc + (isSpace ? tw : 0)) * (tz / 100)
  }
  return w
}

/** Spaces in fonts without a space glyph are drawn as a TJ gap of this many ems. */
export const SPACE_EM = 0.25
