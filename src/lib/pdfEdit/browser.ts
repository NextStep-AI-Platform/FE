/** Browser wiring for the PDF editor: pdf.js with its worker and the bundled Noto fonts, all loaded on demand. */
import type { CvStructured } from '../../types/cvStructured'
import type { FontKind, PdfEditOptions, PdfEditOutcome } from './index'
import type { PdfjsLike } from './textLayer'

const FONT_URLS: Record<FontKind, () => Promise<{ default: string }>> = {
  sans: () => import('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'),
  'sans-bold': () => import('@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf?url'),
  serif: () => import('@expo-google-fonts/noto-serif/400Regular/NotoSerif_400Regular.ttf?url'),
  'serif-bold': () => import('@expo-google-fonts/noto-serif/700Bold/NotoSerif_700Bold.ttf?url'),
  arimo: () => import('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url'),
  'arimo-bold': () => import('@expo-google-fonts/arimo/700Bold/Arimo_700Bold.ttf?url'),
  tinos: () => import('@expo-google-fonts/tinos/400Regular/Tinos_400Regular.ttf?url'),
  'tinos-bold': () => import('@expo-google-fonts/tinos/700Bold/Tinos_700Bold.ttf?url'),
  carlito: () => import('@expo-google-fonts/carlito/400Regular/Carlito_400Regular.ttf?url'),
  'carlito-bold': () => import('@expo-google-fonts/carlito/700Bold/Carlito_700Bold.ttf?url'),
}

async function loadFont(kind: FontKind): Promise<Uint8Array> {
  const { default: url } = await FONT_URLS[kind]()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`font ${kind}: ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

let pdfjsPromise: Promise<PdfjsLike> | null = null
function loadPdfjs(): Promise<PdfjsLike> {
  pdfjsPromise ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs as unknown as PdfjsLike
  })()
  return pdfjsPromise
}

export async function editOriginalPdfInBrowser(file: File, original: CvStructured, edited: CvStructured, opts: PdfEditOptions = {}): Promise<PdfEditOutcome> {
  const [{ editOriginalPdf }, pdfjs] = await Promise.all([import('./index'), loadPdfjs()])
  const bytes = new Uint8Array(await file.arrayBuffer())
  return editOriginalPdf(bytes, original, edited, { pdfjs, loadFont }, opts)
}

/** Render one page of a PDF into a canvas (for the highlighted preview). Returns the scale used. */
export async function renderPdfPage(pdf: Uint8Array, pageIndex: number, canvas: HTMLCanvasElement, width: number): Promise<{ scale: number; height: number; pages: number }> {
  const pdfjs = (await loadPdfjs()) as unknown as typeof import('pdfjs-dist')
  const task = pdfjs.getDocument({ data: pdf.slice() })
  const doc = await task.promise
  try {
    const page = await doc.getPage(pageIndex + 1)
    const base = page.getViewport({ scale: 1 })
    const scale = width / base.width
    const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) })
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise
    return { scale, height: base.height, pages: doc.numPages }
  } finally {
    void task.destroy()
  }
}

/** Look of the uploaded PDF for the "Dựng lại theo phong cách gốc" template; null when unreadable. */
export async function extractStyleInBrowser(file: File): Promise<import('../../data/cvTemplates').OriginalStyle | null> {
  const [{ extractStyle }, pdfjs] = await Promise.all([import('./styleExtract'), loadPdfjs()])
  try {
    return await extractStyle(new Uint8Array(await file.arrayBuffer()), pdfjs)
  } catch {
    return null
  }
}
