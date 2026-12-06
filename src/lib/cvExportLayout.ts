import { getTemplate } from '../data/cvTemplates'

/**
 * Mirror of BE `EXPORT_LAYOUT` (app/services/cv_export.py): the ATS DOCX/PDF export has 4 layouts,
 * every on-screen template maps to one of them. Photo, colors and skill bars only exist in the
 * browser PDF ("Tải PDF đúng mẫu").
 */
export const ATS_EXPORT_LAYOUT: Record<string, 'ats-classic' | 'modern' | 'fresher' | 'it-pro'> = {
  'ats-classic': 'ats-classic', modern: 'modern', fresher: 'fresher', 'it-pro': 'it-pro',
  'student-fresh': 'fresher', 'teacher-warm': 'fresher',
  'tech-chips': 'it-pro', 'engineer-blueprint': 'it-pro', compact: 'it-pro',
  'sidebar-navy': 'modern', 'card-header': 'modern', 'rose-sidebar': 'modern', 'sage-sidebar': 'modern',
  'top-bar': 'modern', 'header-band': 'modern', 'center-timeline': 'modern', 'right-column': 'modern',
  'corporate-split': 'modern', 'hospitality-elegant': 'modern',
  executive: 'ats-classic', timeline: 'ats-classic', creative: 'ats-classic', 'minimal-mono': 'ats-classic',
  'medical-clean': 'ats-classic', 'legal-formal': 'ats-classic', 'sales-impact': 'ats-classic',
}

/** Name of the ATS layout used when exporting DOCX/PDF from the server for this template. */
export const atsLayoutName = (templateId?: string | null) =>
  getTemplate(ATS_EXPORT_LAYOUT[templateId ?? ''] ?? 'ats-classic').name
