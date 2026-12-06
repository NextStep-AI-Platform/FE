import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CvRenderer from '../components/cv-builder/CvRenderer'
import type { CvStructured } from '../types/cvStructured'
import type { CvTemplateDef } from '../data/cvTemplates'

/** A4 rules for the print frame; the app's own stylesheets (Tailwind) are copied in before this. */
const PRINT_FRAME_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cv-print {
  position: static !important; width: 210mm !important; min-height: 297mm; margin: 0 !important;
  box-shadow: none !important; border-radius: 0 !important; overflow: visible !important;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.cv-print:not(.cv-bleed) { padding: 14mm 16mm !important; }
.cv-print.cv-bleed { display: flex; flex-direction: column; }
.cv-print.cv-bleed > .grid:last-child { flex: 1 0 auto; }
.cv-print.cv-bleed .grid > * { -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.cv-print p, .cv-print li, .cv-print span { overflow-wrap: anywhere; }
.cv-print section { break-inside: auto !important; }
.cv-print section > h3 { break-after: avoid; }
.cv-print li, .cv-print section > div > div, .cv-print section > p { break-inside: avoid; }
.cv-print .cv-hl { background: transparent !important; }
`

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** File name suggested by the browser's "Save as PDF": CV-Nguyen-Van-A. */
export function cvFileName(cv: CvStructured): string {
  const slug = cv.personal.fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, d => (d === 'đ' ? 'd' : 'D'))
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `CV-${slug || 'NextStep'}`
}

/** Standalone HTML document with the CV rendered exactly as on screen. */
export function buildPrintHtml(cv: CvStructured, templateId: string | null | undefined, headHtml = '', baseHref = '', template?: CvTemplateDef): string {
  const body = renderToStaticMarkup(createElement(CvRenderer, { cv, templateId, template }))
  const base = baseHref ? `<base href="${escapeHtml(baseHref)}">` : ''
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">${base}<title>${escapeHtml(cvFileName(cv))}</title>`
    + `${headHtml}<style>${PRINT_FRAME_CSS}</style></head><body>${body}</body></html>`
}

const waitFor = (p: Promise<unknown>, ms: number) => Promise.race([p.catch(() => undefined), new Promise(r => setTimeout(r, ms))])

/**
 * Open the browser print dialog for just this CV (choose "Save as PDF" to download).
 * Uses a hidden A4-wide iframe so the page around it is never printed.
 */
export async function printCvPdf(cv: CvStructured, templateId: string | null | undefined, template?: CvTemplateDef): Promise<void> {
  const head = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(n => n.outerHTML).join('')
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  Object.assign(frame.style, {
    position: 'fixed', right: '0', bottom: '0', width: '210mm', height: '297mm',
    border: '0', opacity: '0', pointerEvents: 'none', zIndex: '-1',
  })
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  const win = frame.contentWindow
  if (!doc || !win) { frame.remove(); throw new Error('print frame unavailable') }
  doc.open()
  doc.write(buildPrintHtml(cv, templateId, head, document.baseURI, template))
  doc.close()

  const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
  await waitFor(Promise.all(links.map(l => (l.sheet ? Promise.resolve() : new Promise(r => { l.onload = r; l.onerror = r })))), 4000)
  if (doc.fonts) await waitFor(doc.fonts.ready, 3000)
  await waitFor(Promise.all(Array.from(doc.images).map(img => img.decode())), 3000)

  const pageTitle = document.title
  document.title = doc.title // some browsers name the PDF after the top page
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    document.title = pageTitle
    frame.remove()
  }
  win.addEventListener('afterprint', () => setTimeout(cleanup, 100))
  setTimeout(cleanup, 60_000) // browsers without afterprint
  win.focus()
  win.print()
}
