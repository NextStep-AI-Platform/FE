import type { CvStructured } from '../types/cvStructured'

export type CvSectionKey = 'summary' | 'experience' | 'projects' | 'education' | 'skills' | 'certifications' | 'awards'
export type CvTemplateId =
  | 'ats-classic' | 'modern' | 'fresher' | 'it-pro'
  | 'executive' | 'sidebar-navy' | 'timeline' | 'creative' | 'compact' | 'minimal-mono'
  | 'card-header' | 'rose-sidebar' | 'sage-sidebar' | 'top-bar' | 'header-band' | 'center-timeline'
  | 'tech-chips' | 'right-column' | 'student-fresh' | 'corporate-split'
  | 'medical-clean' | 'teacher-warm' | 'legal-formal' | 'hospitality-elegant' | 'engineer-blueprint' | 'sales-impact'

/** Industry groups used to filter the template gallery. A template may belong to several. */
export type CvTemplateCategory =
  | 'general' | 'it' | 'engineering' | 'business' | 'sales' | 'finance' | 'creative' | 'design'
  | 'hr' | 'healthcare' | 'education' | 'hospitality' | 'logistics' | 'legal' | 'student'

export const CV_TEMPLATE_CATEGORIES: { id: CvTemplateCategory; label: string }[] = [
  { id: 'general', label: 'Phổ thông' },
  { id: 'it', label: 'IT / Phần mềm' },
  { id: 'engineering', label: 'Kỹ thuật / Xây dựng / Cơ khí' },
  { id: 'business', label: 'Kinh doanh / Quản lý' },
  { id: 'sales', label: 'Bán hàng / CSKH' },
  { id: 'finance', label: 'Tài chính / Kế toán / Ngân hàng' },
  { id: 'creative', label: 'Marketing / Truyền thông' },
  { id: 'design', label: 'Thiết kế / Kiến trúc' },
  { id: 'hr', label: 'Nhân sự / Hành chính' },
  { id: 'healthcare', label: 'Y tế / Dược' },
  { id: 'education', label: 'Giáo dục / Đào tạo' },
  { id: 'hospitality', label: 'Nhà hàng / Khách sạn / Du lịch' },
  { id: 'logistics', label: 'Logistics / Xuất nhập khẩu' },
  { id: 'legal', label: 'Luật / Pháp chế' },
  { id: 'student', label: 'Sinh viên / Mới ra trường' },
]

export interface CvTemplateDef {
  id: CvTemplateId // must match ALLOWED_TEMPLATE_IDS in BE
  name: string
  description: string
  categories: CvTemplateCategory[]
  /** Single column without colored blocks: safest for ATS parsing. */
  atsFriendly: boolean
  /** Set when the layout is adapted from a third-party template (see THIRD_PARTY_LICENSES.md). */
  source?: string
  sectionOrder: CvSectionKey[]
  /** Full Tailwind class strings, kept literal so Tailwind can detect them. */
  accent: string
  accentBg: string
  accentBorder: string
  /** Light background used for tinted sidebars, header bands and skill chips. */
  accentTint: string
  layout: 'single' | 'two-column'
  sidebarPosition: 'left' | 'right'
  /** plain = white; filled = dark accent with white text; tinted = light accent background. */
  sidebarStyle: 'plain' | 'filled' | 'tinted'
  /** Where the name block sits in a two-column layout (single column always uses 'top'). */
  headerPlacement: 'top' | 'main' | 'sidebar'
  /**
   * left/center/split: plain text header · banner: full-width dark block · band: full-width tinted
   * block with a contact strip · top-bar: dark strip aligned to a left sidebar · card: rounded dark
   * box in the main column · block: dark block at the top of the sidebar.
   */
  headerStyle: 'left' | 'center' | 'split' | 'banner' | 'band' | 'top-bar' | 'card' | 'block'
  sectionTitle: 'underline' | 'double' | 'filled' | 'bar' | 'plain' | 'line' | 'accent'
  experienceStyle: 'list' | 'timeline'
  skillStyle: 'text' | 'chips'
  contactIcons: boolean
  /** Show contact details as a sidebar section instead of in the header. */
  contactInSidebar: boolean
  /** Move the summary into the header (only used by the band header). */
  summaryInHeader: boolean
  font: 'sans' | 'serif'
  headingFont: 'sans' | 'serif'
  density: 'normal' | 'compact'
  /** Profile photo shape. Forced to 'none' on ATS-friendly templates (photos hurt ATS parsing). */
  photo: 'circle' | 'rounded' | 'none'
  /** How skill self-ratings are drawn. Forced to 'none' on ATS-friendly templates. */
  skillLevel: 'bar' | 'dots' | 'none'
  /** Exact colors (hex) for a template made at runtime; the accent classes then read these CSS variables. */
  colors?: { accent: string; tint: string }
  /** Sidebar share of the page width (0..1) for a template made at runtime. */
  sidebarWidth?: number
}

type StyleDefaults = Omit<CvTemplateDef,
  'id' | 'name' | 'description' | 'categories' | 'atsFriendly' | 'source' | 'sectionOrder'
  | 'accent' | 'accentBg' | 'accentBorder' | 'accentTint' | 'layout'>
const BASE: StyleDefaults = {
  sidebarPosition: 'left', sidebarStyle: 'plain', headerPlacement: 'top', headerStyle: 'left',
  sectionTitle: 'underline', experienceStyle: 'list', skillStyle: 'text',
  contactIcons: false, contactInSidebar: false, summaryInHeader: false,
  font: 'sans', headingFont: 'sans', density: 'normal',
  photo: 'circle', skillLevel: 'bar',
}

// Neutral silhouette so gallery thumbnails show where the photo goes.
const SAMPLE_AVATAR = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#cbd5e1"/>'
  + '<circle cx="32" cy="25" r="11" fill="#f8fafc"/><path d="M12 60c2-13 10-19 20-19s18 6 20 19z" fill="#f8fafc"/></svg>')

const REACTIVE_RESUME = 'Reactive Resume'

const RAW_TEMPLATES: CvTemplateDef[] = [
  // ── Core templates ────────────────────────────────────────────────────────
  {
    ...BASE,
    id: 'ats-classic', name: 'ATS Classic', description: 'Một cột, tối giản, dễ qua hệ thống ATS',
    categories: ['general', 'it', 'engineering', 'finance', 'logistics', 'legal'], atsFriendly: true,
    sectionOrder: ['summary', 'experience', 'projects', 'education', 'skills', 'certifications', 'awards'],
    accent: 'text-slate-900', accentBg: 'bg-slate-900', accentBorder: 'border-slate-900', accentTint: 'bg-slate-100',
    layout: 'single',
  },
  {
    ...BASE,
    id: 'modern', name: 'Modern', description: 'Hai cột, nổi bật kỹ năng',
    categories: ['it', 'business', 'creative'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'projects', 'education', 'certifications', 'awards', 'skills'],
    accent: 'text-blue-700', accentBg: 'bg-blue-700', accentBorder: 'border-blue-700', accentTint: 'bg-blue-50',
    layout: 'two-column',
  },
  {
    ...BASE,
    id: 'fresher', name: 'Fresher / Sinh viên', description: 'Đưa học vấn và dự án lên trước',
    categories: ['student', 'education'], atsFriendly: true,
    sectionOrder: ['summary', 'education', 'projects', 'skills', 'experience', 'awards', 'certifications'],
    accent: 'text-emerald-700', accentBg: 'bg-emerald-700', accentBorder: 'border-emerald-700', accentTint: 'bg-emerald-50',
    layout: 'single',
  },
  {
    ...BASE,
    id: 'it-pro', name: 'IT Professional', description: 'Kỹ năng kỹ thuật ở đầu, nhấn mạnh dự án',
    categories: ['it', 'engineering'], atsFriendly: true,
    sectionOrder: ['summary', 'skills', 'experience', 'projects', 'certifications', 'education', 'awards'],
    accent: 'text-violet-700', accentBg: 'bg-violet-700', accentBorder: 'border-violet-700', accentTint: 'bg-violet-50',
    layout: 'single',
  },
  {
    ...BASE,
    id: 'executive', name: 'Executive', description: 'Font có chân, tên căn giữa, trang trọng cho quản lý / tài chính',
    categories: ['business', 'finance', 'legal'], atsFriendly: true,
    sectionOrder: ['summary', 'experience', 'education', 'certifications', 'skills', 'projects', 'awards'],
    accent: 'text-slate-900', accentBg: 'bg-slate-900', accentBorder: 'border-slate-800', accentTint: 'bg-slate-100',
    layout: 'single', headerStyle: 'center', sectionTitle: 'double', font: 'serif',
  },
  {
    ...BASE,
    id: 'sidebar-navy', name: 'Sidebar Navy', description: 'Cột trái nền xanh đậm chứa liên hệ, kỹ năng, học vấn',
    categories: ['it', 'business', 'logistics'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-blue-950', accentBg: 'bg-blue-950', accentBorder: 'border-blue-950', accentTint: 'bg-blue-50',
    layout: 'two-column', sidebarStyle: 'filled', headerPlacement: 'main', contactInSidebar: true, sectionTitle: 'bar',
  },
  {
    ...BASE,
    id: 'timeline', name: 'Timeline', description: 'Kinh nghiệm dạng dòng thời gian, hợp người đã đi làm nhiều năm',
    categories: ['general', 'business', 'hr', 'logistics', 'healthcare'], atsFriendly: true,
    sectionOrder: ['summary', 'experience', 'projects', 'education', 'skills', 'certifications', 'awards'],
    accent: 'text-teal-700', accentBg: 'bg-teal-600', accentBorder: 'border-teal-600', accentTint: 'bg-teal-50',
    layout: 'single', sectionTitle: 'bar', experienceStyle: 'timeline',
  },
  {
    ...BASE,
    id: 'creative', skillLevel: 'dots', name: 'Creative', description: 'Dải màu đậm phía trên, tiêu đề mục có nền màu',
    categories: ['creative', 'design'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'projects', 'skills', 'awards', 'education', 'certifications'],
    accent: 'text-rose-600', accentBg: 'bg-rose-600', accentBorder: 'border-rose-600', accentTint: 'bg-rose-50',
    layout: 'single', headerStyle: 'banner', sectionTitle: 'filled',
  },
  {
    ...BASE,
    id: 'compact', name: 'Compact', description: 'Chữ nhỏ, khoảng cách gọn, vừa 1 trang cho người nhiều kinh nghiệm',
    categories: ['it', 'engineering', 'finance'], atsFriendly: true,
    sectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'awards'],
    accent: 'text-indigo-700', accentBg: 'bg-indigo-600', accentBorder: 'border-indigo-600', accentTint: 'bg-indigo-50',
    layout: 'single', sectionTitle: 'bar', density: 'compact',
  },
  {
    ...BASE,
    id: 'minimal-mono', name: 'Minimal Mono', description: 'Đen trắng, nhiều khoảng trắng, an toàn với ATS',
    categories: ['general', 'student', 'legal', 'hr', 'healthcare'], atsFriendly: true,
    sectionOrder: ['summary', 'experience', 'education', 'projects', 'skills', 'certifications', 'awards'],
    accent: 'text-black', accentBg: 'bg-black', accentBorder: 'border-black', accentTint: 'bg-neutral-100',
    layout: 'single', sectionTitle: 'plain',
  },

  // ── Layouts adapted from Reactive Resume (MIT) ───────────────────────────
  {
    ...BASE,
    id: 'card-header', name: 'Card Header', description: 'Khối tên màu bo góc ở cột chính, tiêu đề font có chân',
    categories: ['general', 'creative', 'design'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-rose-800', accentBg: 'bg-rose-800', accentBorder: 'border-rose-800', accentTint: 'bg-rose-50',
    layout: 'two-column', headerPlacement: 'main', headerStyle: 'card',
    sectionTitle: 'line', headingFont: 'serif', contactIcons: true,
  },
  {
    ...BASE,
    id: 'rose-sidebar', name: 'Rose Sidebar', description: 'Cột trái nền hồng nhạt, khối tên màu đậm ở đầu cột',
    categories: ['creative', 'design', 'hospitality', 'hr'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-rose-700', accentBg: 'bg-rose-700', accentBorder: 'border-rose-700', accentTint: 'bg-rose-100',
    layout: 'two-column', sidebarStyle: 'tinted', headerPlacement: 'sidebar', headerStyle: 'block',
    sectionTitle: 'line', contactIcons: true,
  },
  {
    ...BASE,
    id: 'sage-sidebar', photo: 'rounded', name: 'Sage', description: 'Cột trái xanh lá dịu, tên căn giữa, liên hệ trong khung',
    categories: ['general', 'healthcare', 'education', 'hr'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-emerald-800', accentBg: 'bg-emerald-800', accentBorder: 'border-emerald-700', accentTint: 'bg-emerald-100',
    layout: 'two-column', sidebarStyle: 'tinted', headerPlacement: 'sidebar', headerStyle: 'center',
    sectionTitle: 'line', headingFont: 'serif', contactIcons: true,
  },
  {
    ...BASE,
    id: 'top-bar', photo: 'rounded', skillLevel: 'dots', name: 'Top Bar', description: 'Thanh màu đất ngang đầu trang, tiêu đề font có chân',
    categories: ['creative', 'design', 'hospitality'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-orange-800', accentBg: 'bg-orange-800', accentBorder: 'border-orange-800', accentTint: 'bg-orange-50',
    layout: 'two-column', headerStyle: 'top-bar',
    sectionTitle: 'accent', headingFont: 'serif', contactIcons: true,
  },
  {
    ...BASE,
    id: 'header-band', name: 'Header Band', description: 'Dải đầu trang chứa tên và tóm tắt, cột phụ bên phải',
    categories: ['business', 'it', 'sales'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-blue-800', accentBg: 'bg-blue-800', accentBorder: 'border-blue-800', accentTint: 'bg-slate-100',
    layout: 'two-column', sidebarPosition: 'right', headerStyle: 'band', summaryInHeader: true,
    sectionTitle: 'line', contactIcons: true,
  },
  {
    ...BASE,
    id: 'center-timeline', skillLevel: 'dots', name: 'Center Timeline', description: 'Tên căn giữa, kinh nghiệm có đường thời gian',
    categories: ['creative', 'it', 'design'], atsFriendly: false, source: REACTIVE_RESUME,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-teal-700', accentBg: 'bg-teal-600', accentBorder: 'border-teal-600', accentTint: 'bg-teal-50',
    layout: 'two-column', headerStyle: 'center',
    sectionTitle: 'accent', experienceStyle: 'timeline', contactIcons: true,
  },

  // ── New NextStep layouts ──────────────────────────────────────────────────
  {
    ...BASE,
    id: 'tech-chips', name: 'Tech Chips', description: 'Kỹ năng dạng thẻ, liên hệ có icon bên phải tên',
    categories: ['it', 'engineering'], atsFriendly: true,
    sectionOrder: ['summary', 'skills', 'experience', 'projects', 'certifications', 'education', 'awards'],
    accent: 'text-cyan-700', accentBg: 'bg-cyan-700', accentBorder: 'border-cyan-600', accentTint: 'bg-cyan-50',
    layout: 'single', headerStyle: 'split', sectionTitle: 'bar', skillStyle: 'chips', contactIcons: true,
  },
  {
    ...BASE,
    id: 'right-column', skillLevel: 'dots', name: 'Right Column', description: 'Kinh nghiệm bên trái, kỹ năng và học vấn ở cột phải',
    categories: ['general', 'business', 'sales', 'education', 'hospitality'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-amber-700', accentBg: 'bg-amber-600', accentBorder: 'border-amber-600', accentTint: 'bg-amber-50',
    layout: 'two-column', sidebarPosition: 'right', sectionTitle: 'accent', contactIcons: true,
  },
  {
    ...BASE,
    id: 'student-fresh', name: 'Student Fresh', description: 'Dải đầu trang tươi sáng, học vấn trước, kỹ năng dạng thẻ',
    categories: ['student', 'education'], atsFriendly: false,
    sectionOrder: ['summary', 'education', 'projects', 'skills', 'experience', 'awards', 'certifications'],
    accent: 'text-emerald-700', accentBg: 'bg-emerald-600', accentBorder: 'border-emerald-600', accentTint: 'bg-emerald-50',
    layout: 'single', headerStyle: 'band', summaryInHeader: true,
    sectionTitle: 'line', skillStyle: 'chips', contactIcons: true,
  },
  {
    ...BASE,
    id: 'corporate-split', name: 'Corporate Split', description: 'Tên trái, liên hệ phải, cột phụ nền xanh nhạt bên phải',
    categories: ['business', 'finance', 'hr'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'projects', 'awards', 'skills', 'education', 'certifications'],
    accent: 'text-sky-800', accentBg: 'bg-sky-800', accentBorder: 'border-sky-800', accentTint: 'bg-sky-50',
    layout: 'two-column', sidebarPosition: 'right', sidebarStyle: 'tinted', headerStyle: 'split', contactIcons: true,
  },

  // ── Industry-focused layouts ──────────────────────────────────────────────
  {
    ...BASE,
    id: 'medical-clean', name: 'Medical Clean', description: 'Gọn gàng, chứng chỉ hành nghề đặt sớm, hợp y tế / dược',
    categories: ['healthcare', 'general'], atsFriendly: true,
    sectionOrder: ['summary', 'certifications', 'experience', 'education', 'skills', 'projects', 'awards'],
    accent: 'text-sky-700', accentBg: 'bg-sky-600', accentBorder: 'border-sky-500', accentTint: 'bg-sky-50',
    layout: 'single', headerStyle: 'center', sectionTitle: 'line', contactIcons: true,
  },
  {
    ...BASE,
    id: 'teacher-warm', photo: 'rounded', name: 'Teacher Warm', description: 'Tông vàng ấm, học vấn và chứng chỉ ở cột phải, hợp giáo dục',
    categories: ['education', 'student', 'hr'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'awards', 'projects', 'education', 'certifications', 'skills'],
    accent: 'text-amber-800', accentBg: 'bg-amber-700', accentBorder: 'border-amber-600', accentTint: 'bg-amber-50',
    layout: 'two-column', sidebarPosition: 'right', sidebarStyle: 'tinted', headerStyle: 'band',
    sectionTitle: 'line', headingFont: 'serif', contactIcons: true,
  },
  {
    ...BASE,
    id: 'legal-formal', name: 'Legal Formal', description: 'Font có chân, tiêu đề kẻ đôi, bố cục nghiêm túc cho luật / tài chính',
    categories: ['legal', 'finance'], atsFriendly: true,
    sectionOrder: ['summary', 'experience', 'education', 'certifications', 'awards', 'skills', 'projects'],
    accent: 'text-stone-900', accentBg: 'bg-stone-800', accentBorder: 'border-stone-700', accentTint: 'bg-stone-100',
    layout: 'single', headerStyle: 'split', sectionTitle: 'double', font: 'serif',
  },
  {
    ...BASE,
    id: 'hospitality-elegant', name: 'Hospitality Elegant', description: 'Cột trái màu tím nhạt, ngoại ngữ nổi bật, hợp khách sạn / du lịch',
    categories: ['hospitality', 'sales'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'awards', 'projects', 'skills', 'education', 'certifications'],
    accent: 'text-purple-800', accentBg: 'bg-purple-800', accentBorder: 'border-purple-700', accentTint: 'bg-purple-50',
    layout: 'two-column', sidebarStyle: 'tinted', headerPlacement: 'sidebar', headerStyle: 'center',
    sectionTitle: 'accent', headingFont: 'serif', contactIcons: true,
  },
  {
    ...BASE,
    id: 'engineer-blueprint', name: 'Engineer Blueprint', description: 'Kỹ năng dạng thẻ và chứng chỉ lên trước, hợp kỹ sư / logistics',
    categories: ['engineering', 'logistics'], atsFriendly: true,
    sectionOrder: ['summary', 'skills', 'certifications', 'experience', 'projects', 'education', 'awards'],
    accent: 'text-blue-900', accentBg: 'bg-blue-900', accentBorder: 'border-blue-800', accentTint: 'bg-blue-50',
    layout: 'single', sectionTitle: 'filled', skillStyle: 'chips', contactIcons: true, density: 'compact',
  },
  {
    ...BASE,
    id: 'sales-impact', skillLevel: 'dots', name: 'Sales Impact', description: 'Dải màu cam nổi bật, thành tích đặt ngay sau kinh nghiệm',
    categories: ['sales', 'creative'], atsFriendly: false,
    sectionOrder: ['summary', 'experience', 'awards', 'skills', 'projects', 'education', 'certifications'],
    accent: 'text-orange-600', accentBg: 'bg-orange-600', accentBorder: 'border-orange-500', accentTint: 'bg-orange-50',
    layout: 'single', headerStyle: 'banner', sectionTitle: 'bar', contactIcons: true,
  },
]

export const CV_TEMPLATES: CvTemplateDef[] = RAW_TEMPLATES.map(t =>
  t.atsFriendly ? { ...t, photo: 'none', skillLevel: 'none' } : t)

export const DEFAULT_TEMPLATE_ID: CvTemplateId = 'ats-classic'

/** Look of an uploaded PDF CV, read by pdfEdit/styleExtract (no PDF code here). */
export interface OriginalStyle {
  /** Hex colors. */
  accent: string
  layout: 'single' | 'two-column'
  sidebarPosition: 'left' | 'right'
  /** Sidebar share of the page width (two-column only). */
  sidebarWidth: number
  sidebarStyle: 'plain' | 'filled' | 'tinted'
  /** Sidebar background (filled/tinted only). */
  sidebarColor?: string
  font: 'sans' | 'serif'
  headerAlign: 'left' | 'center'
  /** Body text size in pt. */
  bodySize: number
  sectionOrder: CvSectionKey[]
  photo: boolean
}

const mixWithWhite = (hex: string, share: number) => {
  const n = parseInt(hex.slice(1), 16)
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(c => Math.round(c + (255 - c) * share))
  return `#${ch.map(c => c.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Hidden template that follows an uploaded PDF's look: columns, sidebar side/width/color, accent,
 * font and section order. Not in the gallery and never exported as ATS DOCX; rendered and printed
 * only in the "Dựng lại theo phong cách gốc" flow.
 */
export function originalMatchTemplate(style: OriginalStyle): CvTemplateDef {
  const twoCol = style.layout === 'two-column'
  const filled = twoCol && style.sidebarStyle === 'filled'
  const tinted = twoCol && style.sidebarStyle === 'tinted'
  const accent = filled && style.sidebarColor ? style.sidebarColor : style.accent
  const tint = tinted && style.sidebarColor ? style.sidebarColor : mixWithWhite(style.accent, 0.88)
  const order = [...style.sectionOrder, ...(['summary', 'experience', 'projects', 'education', 'skills', 'certifications', 'awards'] as CvSectionKey[])
    .filter(k => !style.sectionOrder.includes(k))]
  return {
    ...BASE,
    id: twoCol ? 'sidebar-navy' : 'ats-classic',
    name: 'Phong cách gốc',
    description: 'Dựng lại theo màu sắc, cột và font của file PDF gốc',
    categories: [], atsFriendly: !twoCol && !style.photo,
    sectionOrder: order,
    accent: 'text-[color:var(--cv-accent)]', accentBg: 'bg-[color:var(--cv-accent)]',
    accentBorder: 'border-[color:var(--cv-accent)]', accentTint: 'bg-[color:var(--cv-tint)]',
    layout: style.layout,
    sidebarPosition: style.sidebarPosition,
    sidebarStyle: twoCol ? style.sidebarStyle : 'plain',
    headerPlacement: twoCol ? (filled || tinted ? 'main' : 'top') : 'top',
    headerStyle: style.headerAlign === 'center' ? 'center' : 'left',
    contactInSidebar: filled || tinted,
    font: style.font, headingFont: style.font,
    density: style.bodySize < 10 ? 'compact' : 'normal',
    photo: style.photo ? 'circle' : 'none',
    skillLevel: 'none',
    colors: { accent, tint },
    sidebarWidth: twoCol ? Math.min(0.45, Math.max(0.22, style.sidebarWidth)) : undefined,
  }
}
export const getTemplate = (id?: string | null) => CV_TEMPLATES.find(t => t.id === id) ?? CV_TEMPLATES[0]

/** Sample data used only for gallery thumbnails. */
export const SAMPLE_CV: CvStructured = {
  personal: { fullName: 'Nguyễn Văn A', title: 'Backend Developer', email: 'a@email.com', phone: '0900 000 000', location: 'TP. Hồ Chí Minh', links: [], avatar: SAMPLE_AVATAR },
  summary: 'Lập trình viên backend 2 năm kinh nghiệm với Python và FastAPI.',
  experience: [{ company: 'Công ty ABC', role: 'Backend Developer', start: '01/2023', end: '', current: true, bullets: ['Xây dựng REST API cho hệ thống đặt hàng', 'Tối ưu truy vấn PostgreSQL'] }],
  projects: [{ name: 'NextStep', role: 'Backend', tech: ['FastAPI', 'Docker'], bullets: ['Thiết kế API phân tích CV'] }],
  education: [{ school: 'Đại học Bách Khoa', degree: 'Kỹ sư', major: 'CNTT', start: '2018', end: '2022', gpa: '3.2' }],
  skills: { technical: ['Python', 'FastAPI', 'PostgreSQL', 'Docker'], soft: ['Làm việc nhóm'], languages: ['Tiếng Anh'],
    levels: { Python: 5, FastAPI: 4, PostgreSQL: 4, Docker: 3, 'Tiếng Anh': 4 } },
  certifications: [],
  awards: [],
}
