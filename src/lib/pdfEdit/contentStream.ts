/**
 * Minimal PDF content-stream interpreter: finds every text-showing operator with its exact
 * start/end position, font, size and fill color, and can blank chosen operators so the old
 * text is really gone (not just hidden under a white box, which ATS parsers would still read).
 */
import {
  PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream,
  type PDFContext, type PDFDocument, type PDFPage, type PDFObject,
} from 'pdf-lib'
import { Encodings, Font as StdFont } from '@pdf-lib/standard-fonts'

export type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export function mul(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1
  const [a2, b2, c2, d2, e2, f2] = m2
  return [a1 * a2 + b1 * c2, a1 * b2 + b1 * d2, c1 * a2 + d1 * c2, c1 * b2 + d1 * d2, e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2]
}

// ── Tokenizer ───────────────────────────────────────────────────────────────
type Tok =
  | { t: 'num'; v: number; s: number; e: number }
  | { t: 'name'; v: string; s: number; e: number }
  | { t: 'str'; v: Uint8Array; s: number; e: number }
  | { t: 'arr'; v: Tok[]; s: number; e: number }
  | { t: 'dict'; s: number; e: number }
  | { t: 'op'; v: string; s: number; e: number }
  | { t: 'other'; s: number; e: number }

const isWs = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32
const isDelim = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37

class Lexer {
  i = 0
  constructor(readonly b: Uint8Array) {}

  private skipWs() {
    const b = this.b
    while (this.i < b.length) {
      const c = b[this.i]
      if (isWs(c)) this.i++
      else if (c === 37) { while (this.i < b.length && b[this.i] !== 10 && b[this.i] !== 13) this.i++ }
      else break
    }
  }

  next(): Tok | null {
    this.skipWs()
    const b = this.b
    if (this.i >= b.length) return null
    const s = this.i
    const c = b[s]
    if (c === 40) return { t: 'str', v: this.literal(), s, e: this.i }
    if (c === 60 && b[s + 1] === 60) { this.i += 2; this.skipDict(); return { t: 'dict', s, e: this.i } }
    if (c === 60) return { t: 'str', v: this.hex(), s, e: this.i }
    if (c === 91) {
      this.i++
      const items: Tok[] = []
      for (;;) {
        this.skipWs()
        if (this.i >= b.length) throw new Error('unterminated array')
        if (b[this.i] === 93) { this.i++; break }
        const tok = this.next()
        if (!tok) throw new Error('unterminated array')
        items.push(tok)
      }
      return { t: 'arr', v: items, s, e: this.i }
    }
    if (c === 47) {
      this.i++
      while (this.i < b.length && !isWs(b[this.i]) && !isDelim(b[this.i])) this.i++
      return { t: 'name', v: new TextDecoder('latin1').decode(b.subarray(s + 1, this.i)), s, e: this.i }
    }
    if (c === 93 || c === 41 || c === 62 || c === 123 || c === 125) { this.i++; return { t: 'other', s, e: this.i } }
    while (this.i < b.length && !isWs(b[this.i]) && !isDelim(b[this.i])) this.i++
    const word = new TextDecoder('latin1').decode(b.subarray(s, this.i))
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: parseFloat(word), s, e: this.i }
    if (word === 'BI') this.skipInlineImage()
    return { t: 'op', v: word, s, e: this.i }
  }

  private literal(): Uint8Array {
    const b = this.b
    const out: number[] = []
    let depth = 0
    this.i++
    while (this.i < b.length) {
      const c = b[this.i++]
      if (c === 92) {
        const n = b[this.i++]
        if (n === 110) out.push(10)
        else if (n === 114) out.push(13)
        else if (n === 116) out.push(9)
        else if (n === 98) out.push(8)
        else if (n === 102) out.push(12)
        else if (n === 13) { if (b[this.i] === 10) this.i++ }
        else if (n === 10) { /* line continuation */ }
        else if (n >= 48 && n <= 55) {
          let v = n - 48
          for (let k = 0; k < 2 && b[this.i] >= 48 && b[this.i] <= 55; k++) v = v * 8 + (b[this.i++] - 48)
          out.push(v & 255)
        } else out.push(n)
      } else if (c === 40) { depth++; out.push(c) }
      else if (c === 41) { if (depth === 0) break; depth--; out.push(c) }
      else out.push(c)
    }
    return Uint8Array.from(out)
  }

  private hex(): Uint8Array {
    const b = this.b
    this.i++
    let digits = ''
    while (this.i < b.length && b[this.i] !== 62) {
      const ch = String.fromCharCode(b[this.i++])
      if (/[0-9a-fA-F]/.test(ch)) digits += ch
    }
    this.i++
    if (digits.length % 2) digits += '0'
    const out = new Uint8Array(digits.length / 2)
    for (let k = 0; k < out.length; k++) out[k] = parseInt(digits.substr(k * 2, 2), 16)
    return out
  }

  private skipDict() {
    let depth = 1
    const b = this.b
    while (this.i < b.length && depth > 0) {
      if (b[this.i] === 60 && b[this.i + 1] === 60) { depth++; this.i += 2 }
      else if (b[this.i] === 62 && b[this.i + 1] === 62) { depth--; this.i += 2 }
      else if (b[this.i] === 40) this.literal()
      else this.i++
    }
  }

  /** Inline image data is binary: jump from ID to the EI that follows whitespace. */
  private skipInlineImage() {
    const b = this.b
    while (this.i < b.length - 1 && !(b[this.i] === 73 && b[this.i + 1] === 68 && isWs(b[this.i + 2] ?? 32) && isWs(b[this.i - 1]))) this.i++
    this.i += 3
    while (this.i < b.length - 1 && !(isWs(b[this.i - 1]) && b[this.i] === 69 && b[this.i + 1] === 73 && (this.i + 2 >= b.length || isWs(b[this.i + 2]) || isDelim(b[this.i + 2])))) this.i++
    this.i += 2
  }
}

// ── Fonts: glyph widths and codes ───────────────────────────────────────────
export interface FontInfo {
  baseName: string
  twoByte: boolean
  /** Displacement in text space units per 1 unit of font size for a code. */
  width: (code: number) => number
  /** Widths could not be read exactly (e.g. non-standard font without /Widths). */
  approximate: boolean
  vertical: boolean
}

const STD_ALIASES: Record<string, string> = {
  Arial: 'Helvetica', 'Arial-Bold': 'Helvetica-Bold', 'Arial,Bold': 'Helvetica-Bold', ArialMT: 'Helvetica',
  'Arial-BoldMT': 'Helvetica-Bold', TimesNewRoman: 'Times-Roman', 'TimesNewRoman,Bold': 'Times-Bold',
  'TimesNewRomanPSMT': 'Times-Roman', 'TimesNewRomanPS-BoldMT': 'Times-Bold', CourierNew: 'Courier',
}
const STD_NAMES = new Set(['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Times-Roman',
  'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'])
let winAnsiNames: Map<number, string> | null = null

function standardWidths(baseName: string): ((code: number) => number) | null {
  const clean = baseName.replace(/^[A-Z]{6}\+/, '')
  const std = STD_NAMES.has(clean) ? clean : STD_ALIASES[clean]
  if (!std) return null
  const font = StdFont.load(std as Parameters<typeof StdFont.load>[0])
  const byName = new Map(font.CharMetrics.map(m => [m.N, m.WX]))
  if (!winAnsiNames) {
    winAnsiNames = new Map()
    for (const cp of Encodings.WinAnsi.supportedCodePoints) {
      const { code, name } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp)
      winAnsiNames.set(code, name)
    }
  }
  const names = winAnsiNames
  return code => (byName.get(names.get(code) ?? '') ?? 500) / 1000
}

const num = (o: PDFObject | undefined, d = 0) => (o instanceof PDFNumber ? o.asNumber() : d)
const nameOf = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : '')

export function readFont(dict: PDFDict): FontInfo {
  const subtype = nameOf(dict.lookup(PDFName.of('Subtype')))
  const baseName = nameOf(dict.lookup(PDFName.of('BaseFont'))) || 'Unknown'
  if (subtype === 'Type0') {
    const enc = nameOf(dict.lookup(PDFName.of('Encoding')))
    const desc = dict.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict)
    const dw = num(desc.lookup(PDFName.of('DW')), 1000)
    const widths = new Map<number, number>()
    const w = desc.lookup(PDFName.of('W'))
    if (w instanceof PDFArray) {
      for (let k = 0; k < w.size();) {
        const first = num(w.lookup(k))
        const second = w.lookup(k + 1)
        if (second instanceof PDFArray) {
          for (let j = 0; j < second.size(); j++) widths.set(first + j, num(second.lookup(j)))
          k += 2
        } else {
          const last = num(second)
          const value = num(w.lookup(k + 2))
          for (let c = first; c <= last; c++) widths.set(c, value)
          k += 3
        }
      }
    }
    const identity = enc === 'Identity-H' || enc === 'Identity-V'
    return { baseName, twoByte: true, width: c => (widths.get(c) ?? dw) / 1000, approximate: !identity, vertical: enc === 'Identity-V' }
  }
  const first = num(dict.lookup(PDFName.of('FirstChar')))
  const widthsArr = dict.lookup(PDFName.of('Widths'))
  const descriptor = dict.lookup(PDFName.of('FontDescriptor'))
  const missing = descriptor instanceof PDFDict ? num(descriptor.lookup(PDFName.of('MissingWidth'))) : 0
  let scale = 1 / 1000
  if (subtype === 'Type3') {
    const fm = dict.lookup(PDFName.of('FontMatrix'))
    scale = fm instanceof PDFArray ? num(fm.lookup(0), 0.001) : 0.001
  }
  if (widthsArr instanceof PDFArray) {
    const list = Array.from({ length: widthsArr.size() }, (_, k) => num(widthsArr.lookup(k)))
    return { baseName, twoByte: false, width: c => (list[c - first] ?? missing) * scale, approximate: false, vertical: false }
  }
  const std = standardWidths(baseName)
  return { baseName, twoByte: false, width: std ?? (() => 0.5), approximate: !std, vertical: false }
}

// ── Interpreter ─────────────────────────────────────────────────────────────
export interface ShowOp {
  /** Key of the stream holding the operator ('page' or a Form XObject ref). */
  stream: string
  operandStart: number
  operandEnd: number
  kind: 'Tj' | 'TJ' | "'" | '"'
  x0: number; y0: number; x1: number; y1: number
  size: number
  font: string
  color: [number, number, number]
  rotated: boolean
  invisible: boolean
  approximate: boolean
  /** Indirect reference of the font dictionary, when it has one (needed to draw with it again). */
  fontRef?: PDFRef
  /** Text state in user space: character/word spacing (already scaled) and horizontal scaling %. */
  tc: number
  tw: number
  tz: number
  /** Byte range of the whole operation (first operand … operator), for inserting state changes around it. */
  opStart: number
  opEnd: number
  /** Current text rise, and the page-space y per unit of rise (to move the text with Ts). */
  rise: number
  riseScale: number
}

/** A painted path, clip, image or shading with its page-space bounding box. */
export interface GraphicItem {
  stream: string
  start: number
  end: number
  kind: 'path' | 'clip' | 'image' | 'shading'
  x0: number; y0: number; x1: number; y1: number
  ctm: Matrix
  /** Innermost q…Q group (index into PageScan.groups), or -1. */
  group: number
  /** Fill color of a filled path. */
  fill?: [number, number, number]
}

/** A q…Q block: its byte range, the CTM in force at "q", and its parent group. */
export interface QGroup { stream: string; start: number; end: number; ctm: Matrix; parent: number; insideText: boolean }

interface GState {
  ctm: Matrix
  font: FontInfo | null
  fontKey: string
  fontRef?: PDFRef
  fs: number
  tc: number; tw: number; tz: number; tl: number; rise: number; tr: number
  color: [number, number, number]
  csComps: number
}

export interface StreamInfo {
  key: string
  bytes: Uint8Array
  /** Form XObjects only. */
  ref?: PDFRef
  uses: number
}

export interface PageScan {
  ops: ShowOp[]
  streams: Map<string, StreamInfo>
  graphics: GraphicItem[]
  groups: QGroup[]
  /** Group of each show op (same order as ops), or -1. */
  opGroups: number[]
}

/** Bounding box of points transformed by a matrix. */
function bbox(points: Array<[number, number]>, m: Matrix): [number, number, number, number] {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
  for (const [x, y] of points) {
    const px = x * m[0] + y * m[2] + m[4]
    const py = x * m[1] + y * m[3] + m[5]
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py)
  }
  return [x0, y0, x1, y1]
}

function toRgb(comps: number[]): [number, number, number] {
  if (comps.length === 1) return [comps[0], comps[0], comps[0]]
  if (comps.length === 4) {
    const [c, m, y, k] = comps
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  if (comps.length >= 3) return [comps[0], comps[1], comps[2]]
  return [0, 0, 0]
}

function decodeStream(obj: PDFObject | undefined): Uint8Array {
  if (obj instanceof PDFRawStream) return decodePDFRawStream(obj).decode()
  if (obj instanceof PDFStream) return (obj as unknown as { getContents(): Uint8Array }).getContents()
  throw new Error('unsupported content stream')
}

export function pageContentBytes(page: PDFPage): Uint8Array {
  const contents = page.node.Contents()
  const parts: Uint8Array[] = []
  if (contents instanceof PDFArray) {
    for (let k = 0; k < contents.size(); k++) parts.push(decodeStream(contents.lookup(k)))
  } else if (contents) parts.push(decodeStream(contents))
  const total = parts.reduce((n, p) => n + p.length + 1, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length; out[at++] = 10 }
  return out
}

/** Interpret a page (and its Form XObjects) and list every text-showing operator. */
export function scanPage(doc: PDFDocument, page: PDFPage): PageScan {
  const ops: ShowOp[] = []
  const opGroups: number[] = []
  const graphics: GraphicItem[] = []
  const groups: QGroup[] = []
  const streams = new Map<string, StreamInfo>()
  const fontCache = new Map<PDFObject, FontInfo>()
  const context: PDFContext = doc.context

  const run = (key: string, bytes: Uint8Array, resources: PDFDict | undefined, initialCtm: Matrix, depth: number) => {
    if (depth > 8) throw new Error('form nesting too deep')
    const lex = new Lexer(bytes)
    const stack: GState[] = []
    const groupStack: number[] = []
    let inText = false
    let pathStart = -1
    let pathPoints: Array<[number, number]> = []
    let pendingClip = false
    let opStart = -1
    let gs: GState = { ctm: initialCtm, font: null, fontKey: '', fs: 0, tc: 0, tw: 0, tz: 100, tl: 0, rise: 0, tr: 0, color: [0, 0, 0], csComps: 1 }
    let tm: Matrix = IDENTITY
    let tlm: Matrix = IDENTITY
    let operands: Tok[] = []
    const n = (k: number) => { const t = operands[operands.length - k]; return t && t.t === 'num' ? t.v : 0 }
    const fontRefOf = (name: string) => {
      const fonts = resources?.lookup(PDFName.of('Font'))
      const raw = fonts instanceof PDFDict ? fonts.get(PDFName.of(name)) : undefined
      return raw instanceof PDFRef ? raw : undefined
    }
    const fontDict = (name: string): FontInfo | null => {
      const fonts = resources?.lookup(PDFName.of('Font'))
      if (!(fonts instanceof PDFDict)) return null
      const raw = fonts.get(PDFName.of(name))
      const dict = fonts.lookup(PDFName.of(name))
      if (!(dict instanceof PDFDict)) return null
      const cacheKey = raw ?? dict
      if (!fontCache.has(cacheKey)) fontCache.set(cacheKey, readFont(dict))
      return fontCache.get(cacheKey)!
    }
    const csComps = (name: string) => {
      if (name === 'DeviceGray' || name === 'CalGray' || name === 'G') return 1
      if (name === 'DeviceCMYK' || name === 'CMYK') return 4
      if (name === 'DeviceRGB' || name === 'CalRGB' || name === 'RGB') return 3
      const spaces = resources?.lookup(PDFName.of('ColorSpace'))
      const cs = spaces instanceof PDFDict ? spaces.lookup(PDFName.of(name)) : undefined
      if (cs instanceof PDFArray && nameOf(cs.lookup(0)) === 'ICCBased') {
        const icc = cs.lookup(1)
        if (icc instanceof PDFRawStream) return num(icc.dict.lookup(PDFName.of('N')), 3)
      }
      return 3
    }
    const advance = (tx: number) => { tm = mul([1, 0, 0, 1, tx, 0], tm) }
    const origin = () => {
      const trm = mul([gs.fs * (gs.tz / 100), 0, 0, gs.fs, 0, gs.rise], mul(tm, gs.ctm))
      return [trm[4], trm[5]] as const
    }
    const show = (kind: ShowOp['kind'], operand: Tok) => {
      const font = gs.font
      const [x0, y0] = origin()
      const th = gs.tz / 100
      const glyphs = (bytes: Uint8Array) => {
        const step = font?.twoByte ? 2 : 1
        for (let k = 0; k + step - 1 < bytes.length; k += step) {
          const code = step === 2 ? (bytes[k] << 8) | bytes[k + 1] : bytes[k]
          const w0 = font ? font.width(code) : 0.5
          const space = step === 1 && code === 32 ? gs.tw : 0
          advance((w0 * gs.fs + gs.tc + space) * th)
        }
      }
      if (operand.t === 'str') glyphs(operand.v)
      else if (operand.t === 'arr') {
        for (const item of operand.v) {
          if (item.t === 'str') glyphs(item.v)
          else if (item.t === 'num') advance((-item.v / 1000) * gs.fs * th)
        }
      }
      const [x1, y1] = origin()
      const m = mul(tm, gs.ctm)
      const scale = Math.hypot(m[2], m[3])
      const hScale = Math.hypot(m[0], m[1])
      opGroups.push(groupStack.length ? groupStack[groupStack.length - 1] : -1)
      ops.push({
        stream: key, operandStart: operand.s, operandEnd: operand.e, kind,
        x0, y0, x1, y1, size: gs.fs * scale, font: font?.baseName ?? 'Unknown', color: gs.color,
        rotated: Math.abs(m[1]) > 1e-3 * scale || Math.abs(m[2]) > 1e-3 * scale || m[0] < 0 || !!font?.vertical,
        invisible: gs.tr === 3 || gs.tr === 7,
        approximate: !font || font.approximate,
        fontRef: gs.fontRef,
        tc: gs.tc * hScale, tw: gs.tw * hScale, tz: gs.tz,
        opStart, opEnd: opEndAt,
        rise: gs.rise, riseScale: m[3],
      })
    }

    let opEndAt = 0
    const currentGroup = () => (groupStack.length ? groupStack[groupStack.length - 1] : -1)
    const addGraphic = (kind: GraphicItem['kind'], start: number, end: number, box: [number, number, number, number], fill?: [number, number, number]) =>
      graphics.push({ stream: key, start, end, kind, x0: box[0], y0: box[1], x1: box[2], y1: box[3], ctm: gs.ctm, group: currentGroup(), ...(fill ? { fill } : {}) })
    for (let tok = lex.next(); tok; tok = lex.next()) {
      if (tok.t !== 'op') { operands.push(tok); continue }
      opStart = operands.length ? operands[0].s : tok.s
      opEndAt = tok.e
      switch (tok.v) {
        case 'q':
          stack.push({ ...gs })
          groups.push({ stream: key, start: tok.s, end: bytes.length, ctm: gs.ctm, parent: currentGroup(), insideText: inText })
          groupStack.push(groups.length - 1)
          break
        case 'Q': {
          gs = stack.pop() ?? gs
          const g = groupStack.pop()
          if (g !== undefined) groups[g].end = tok.e
          break
        }
        case 'BT': inText = true; tm = IDENTITY; tlm = IDENTITY; break
        case 'ET': inText = false; break
        case 'm': case 'l':
          if (pathStart < 0) pathStart = opStart
          pathPoints.push([n(2), n(1)])
          break
        case 'c':
          if (pathStart < 0) pathStart = opStart
          pathPoints.push([n(6), n(5)], [n(4), n(3)], [n(2), n(1)])
          break
        case 'v': case 'y':
          if (pathStart < 0) pathStart = opStart
          pathPoints.push([n(4), n(3)], [n(2), n(1)])
          break
        case 're': {
          if (pathStart < 0) pathStart = opStart
          const [x, y, w, h] = [n(4), n(3), n(2), n(1)]
          pathPoints.push([x, y], [x + w, y + h])
          break
        }
        case 'h': break
        case 'W': case 'W*': pendingClip = true; break
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
          if (pathStart >= 0 && pathPoints.length) {
            const kind = pendingClip ? 'clip' : tok.v === 'n' ? null : 'path'
            const filled = kind === 'path' && !['S', 's'].includes(tok.v)
            if (kind) addGraphic(kind, pathStart, tok.e, bbox(pathPoints, gs.ctm), filled ? gs.color : undefined)
          }
          pathStart = -1
          pathPoints = []
          pendingClip = false
          break
        }
        case 'sh': addGraphic('shading', opStart, tok.e, [-1e6, -1e6, 1e6, 1e6]); break
        case 'BI': addGraphic('image', tok.s, tok.e, bbox([[0, 0], [1, 1]], gs.ctm)); break
        case 'cm': gs.ctm = mul([n(6), n(5), n(4), n(3), n(2), n(1)], gs.ctm); break
        case 'Tf': {
          const nameTok = operands[operands.length - 2]
          gs.fontKey = nameTok?.t === 'name' ? nameTok.v : ''
          gs.font = fontDict(gs.fontKey)
          gs.fontRef = fontRefOf(gs.fontKey)
          gs.fs = n(1)
          break
        }
        case 'Tc': gs.tc = n(1); break
        case 'Tw': gs.tw = n(1); break
        case 'Tz': gs.tz = n(1); break
        case 'TL': gs.tl = n(1); break
        case 'Ts': gs.rise = n(1); break
        case 'Tr': gs.tr = n(1); break
        case 'Td': tlm = mul([1, 0, 0, 1, n(2), n(1)], tlm); tm = tlm; break
        case 'TD': gs.tl = -n(1); tlm = mul([1, 0, 0, 1, n(2), n(1)], tlm); tm = tlm; break
        case 'Tm': tlm = [n(6), n(5), n(4), n(3), n(2), n(1)]; tm = tlm; break
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; break
        case 'Tj': case 'TJ': {
          const operand = operands[operands.length - 1]
          if (operand && (operand.t === 'str' || operand.t === 'arr')) show(tok.v, operand)
          break
        }
        case "'": case '"': {
          if (tok.v === '"') { gs.tw = n(3); gs.tc = n(2) }
          tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm
          const operand = operands[operands.length - 1]
          if (operand?.t === 'str') show(tok.v, operand)
          break
        }
        case 'g': gs.color = toRgb([n(1)]); gs.csComps = 1; break
        case 'rg': gs.color = toRgb([n(3), n(2), n(1)]); gs.csComps = 3; break
        case 'k': gs.color = toRgb([n(4), n(3), n(2), n(1)]); gs.csComps = 4; break
        case 'cs': {
          const t = operands[operands.length - 1]
          gs.csComps = t?.t === 'name' ? csComps(t.v) : 3
          gs.color = [0, 0, 0]
          break
        }
        case 'sc': case 'scn': {
          const comps = operands.filter(t => t.t === 'num').map(t => (t as { v: number }).v)
          if (comps.length >= gs.csComps) gs.color = toRgb(comps.slice(-gs.csComps))
          break
        }
        case 'Do': {
          const t = operands[operands.length - 1]
          const xobjects = resources?.lookup(PDFName.of('XObject'))
          if (t?.t !== 'name' || !(xobjects instanceof PDFDict)) break
          const ref = xobjects.get(PDFName.of(t.v))
          const xobj = xobjects.lookup(PDFName.of(t.v))
          if (xobj instanceof PDFRawStream && nameOf(xobj.dict.lookup(PDFName.of('Subtype'))) === 'Image') {
            addGraphic('image', opStart, tok.e, bbox([[0, 0], [1, 1]], gs.ctm))
            break
          }
          if (!(xobj instanceof PDFRawStream) || nameOf(xobj.dict.lookup(PDFName.of('Subtype'))) !== 'Form') break
          const formKey = ref instanceof PDFRef ? ref.toString() : `inline-${t.v}-${depth}`
          const existing = streams.get(formKey)
          if (existing) { existing.uses++; break }
          const matrixArr = xobj.dict.lookup(PDFName.of('Matrix'))
          const fm: Matrix = matrixArr instanceof PDFArray
            ? [0, 1, 2, 3, 4, 5].map(k => num(matrixArr.lookup(k))) as Matrix : IDENTITY
          const formRes = xobj.dict.lookup(PDFName.of('Resources'))
          const formBytes = decodePDFRawStream(xobj).decode()
          streams.set(formKey, { key: formKey, bytes: formBytes, ref: ref instanceof PDFRef ? ref : undefined, uses: 1 })
          run(formKey, formBytes, formRes instanceof PDFDict ? formRes : resources, mul(fm, gs.ctm), depth + 1)
          break
        }
      }
      operands = []
    }
  }

  const bytes = pageContentBytes(page)
  streams.set('page', { key: 'page', bytes, uses: 1 })
  const resources = page.node.Resources()
  void context
  run('page', bytes, resources, IDENTITY, 0)
  return { ops, streams, graphics, groups, opGroups }
}

/** A byte-range replacement in a content stream; start === end inserts. */
export interface StreamEdit { start: number; end: number; text: string }

/** Apply non-overlapping edits (insertions at the same offset keep their given order). */
export function spliceStream(bytes: Uint8Array, edits: StreamEdit[]): Uint8Array {
  const sorted = edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.start - b.start || a.i - b.i)
  const parts: Uint8Array[] = []
  let at = 0
  const enc = new TextEncoder()
  for (const ed of sorted) {
    if (ed.start < at) continue
    parts.push(bytes.subarray(at, ed.start))
    parts.push(enc.encode(ed.text))
    at = ed.end
  }
  parts.push(bytes.subarray(at))
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let k = 0
  for (const p of parts) { out.set(p, k); k += p.length }
  return out
}

/** Edits that replace the operands of the given operators with an empty string/array. */
export const blankEdits = (ops: ShowOp[]): StreamEdit[] =>
  ops.map(op => ({ start: op.operandStart, end: op.operandEnd, text: op.kind === 'TJ' ? '[]' : '()' }))

/** Replace the operands of the given operators with an empty string/array. */
export function blankOperators(bytes: Uint8Array, ops: ShowOp[]): Uint8Array {
  return spliceStream(bytes, blankEdits(ops))
}

/** Write edited stream bytes back into the document. */
export function writeStreams(doc: PDFDocument, page: PDFPage, edited: Map<string, Uint8Array>, streams: Map<string, StreamInfo>) {
  const ctx = doc.context
  for (const [key, bytes] of edited) {
    if (key === 'page') {
      const ref = ctx.register(ctx.flateStream(bytes))
      page.node.set(PDFName.of('Contents'), ref)
      continue
    }
    const info = streams.get(key)
    if (!info?.ref) throw new Error('cannot rewrite inline form')
    const old = ctx.lookup(info.ref)
    if (!(old instanceof PDFRawStream)) throw new Error('form stream missing')
    const fresh = ctx.flateStream(bytes)
    for (const [k, v] of old.dict.entries()) {
      const name = k.decodeText()
      if (name === 'Filter' || name === 'DecodeParms' || name === 'Length') continue
      fresh.dict.set(k, v)
    }
    ctx.assign(info.ref, fresh)
  }
}
