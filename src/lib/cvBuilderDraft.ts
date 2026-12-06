import { normalizeCv } from './cvStructured'
import { DEFAULT_TEMPLATE_ID } from '../data/cvTemplates'
import type { CvStructured } from '../types/cvStructured'

/** Builder draft kept in this browser so an accidental close never loses work. */
export const CV_BUILDER_DRAFT_KEY = 'ns-cv-builder-draft'

export interface CvBuilderDraft { cv: CvStructured; templateId: string }

export function loadCvBuilderDraft(): CvBuilderDraft | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CV_BUILDER_DRAFT_KEY) || 'null')
    if (!raw?.cv) return null
    return { cv: normalizeCv(raw.cv), templateId: typeof raw.templateId === 'string' ? raw.templateId : DEFAULT_TEMPLATE_ID }
  } catch {
    return null
  }
}

export function saveCvBuilderDraft(draft: CvBuilderDraft) {
  try { localStorage.setItem(CV_BUILDER_DRAFT_KEY, JSON.stringify(draft)) } catch { /* storage unavailable */ }
}

export function clearCvBuilderDraft() {
  try { localStorage.removeItem(CV_BUILDER_DRAFT_KEY) } catch { /* storage unavailable */ }
}
