/** Light helpers for the "PDF giữ bố cục gốc" UI; no PDF libraries here so they stay in the main bundle. */
import type { CvStructured } from '../../types/cvStructured'
import type { ChangeReport, Reason } from './index'

const SECTION: Record<string, string> = {
  experience: 'Kinh nghiệm', projects: 'Dự án', education: 'Học vấn', certifications: 'Chứng chỉ', awards: 'Giải thưởng',
}
const FIELD: Record<string, string> = {
  fullName: 'Họ tên', title: 'Chức danh', email: 'Email', phone: 'Điện thoại', location: 'Địa chỉ', links: 'Liên kết',
  role: 'Vị trí', company: 'Công ty', start: 'Bắt đầu', end: 'Kết thúc', bullets: 'Gạch đầu dòng', name: 'Tên',
  tech: 'Công nghệ', school: 'Trường', degree: 'Bằng cấp', major: 'Chuyên ngành', gpa: 'GPA', issuer: 'Đơn vị cấp',
  year: 'Năm', description: 'Mô tả', technical: 'Kỹ năng chuyên môn', soft: 'Kỹ năng mềm', languages: 'Ngoại ngữ',
}

/** "experience[0].bullets[1]" → "Kinh nghiệm 1 · Gạch đầu dòng 2". */
export function pathLabel(path: string): string {
  if (path === 'summary') return 'Tóm tắt'
  const parts = path.split('.').map(part => {
    const m = /^(\w+)(?:\[(\d+)\])?$/.exec(part)
    if (!m) return part
    const [, key, index] = m
    if (key === 'personal') return 'Thông tin cá nhân'
    if (key === 'skills') return 'Kỹ năng'
    const name = SECTION[key] ?? FIELD[key] ?? key
    return index === undefined ? name : `${name} ${Number(index) + 1}`
  })
  return parts.filter((p, i) => !(i === 0 && p === 'Kỹ năng' && parts.length > 1)).join(' · ')
}

export const REASON_LABEL: Record<Reason, string> = {
  applied: 'Đã áp dụng',
  'not-found': 'Không tìm thấy chữ cũ trong file',
  ambiguous: 'Chữ cũ xuất hiện ở nhiều chỗ',
  unfit: 'Không vừa chỗ',
  unsupported: 'Không sửa tự động được',
  unverified: 'Không kiểm chứng được',
}

export const ERROR_LABEL: Record<string, string> = {
  scanned: 'File này là ảnh quét (không có lớp chữ) nên không sửa trực tiếp được. Hãy dùng "PDF đúng mẫu".',
  encrypted: 'File PDF đang được đặt mật khẩu hoặc mã hóa. Hãy bỏ bảo vệ rồi thử lại, hoặc dùng "PDF đúng mẫu".',
  unreadable: 'Không đọc được file PDF này. Hãy thử file khác hoặc dùng "PDF đúng mẫu".',
  mismatch: 'Không kiểm chứng được bản sửa nên không tạo file. Hãy dùng "PDF đúng mẫu".',
  'different-file': 'File này có vẻ không phải CV đã phân tích. Hãy chọn đúng file PDF bạn đã tải lên.',
}

/** "Nguyễn Văn A" → "CV-Nguyen-Van-A-da-sua.pdf". */
export function editedPdfName(cv: CvStructured): string {
  const slug = cv.personal.fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, d => (d === 'đ' ? 'd' : 'D'))
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `CV-${slug || 'NextStep'}-da-sua.pdf`
}

/** The original upload was a PDF file, so the "keep original layout" export applies. */
export function isPdfUpload(input: { mode?: string; fileName?: string; mimeType?: string } | undefined): boolean {
  if (!input || input.mode !== 'file') return false
  return input.mimeType === 'application/pdf' || /\.pdf$/i.test(input.fileName ?? '')
}

/** Reasons in the order the report lists them (most actionable first). */
export const REASON_ORDER: Reason[] = ['ambiguous', 'unfit', 'not-found', 'unsupported', 'unverified']

export interface ChangeGroup<C> {
  change: C | null
  reports: ChangeReport[]
  status: 'applied' | 'partial' | 'none'
}

const covers = (changePath: string, path: string) =>
  path === changePath || path.startsWith(`${changePath}[`) || path.startsWith(`${changePath}.`)

/**
 * Group per-field reports by the AI suggestion that caused them (the most specific path wins), so
 * the counts match the suggestions the user accepted. Reports no suggestion covers (hand edits)
 * come last, in a group with change = null.
 */
export function groupByChange<C extends { path: string }>(reports: ChangeReport[], changes: C[]): ChangeGroup<C>[] {
  const groups = new Map<C | null, ChangeReport[]>()
  for (const r of reports) {
    const owner = changes.filter(c => covers(c.path, r.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? null
    groups.set(owner, [...(groups.get(owner) ?? []), r])
  }
  const status = (rs: ChangeReport[]): ChangeGroup<C>['status'] => {
    const n = rs.filter(r => r.reason === 'applied').length
    return n === rs.length ? 'applied' : n ? 'partial' : 'none'
  }
  const ordered = [...changes.filter(c => groups.has(c)), ...(groups.has(null) ? [null] : [])]
  return ordered.map(c => ({ change: c, reports: groups.get(c)!, status: status(groups.get(c)!) }))
}

const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')

/** JD keywords present in the text an ATS reads from the file (case-insensitive, unique). */
export function jdMatch(text: string, keywords: string[]): { hit: string[]; missing: string[] } {
  const hay = fold(text)
  const unique = [...new Map(keywords.map(k => [fold(k.trim()), k.trim()] as const).filter(([k]) => k)).values()]
  const hit = unique.filter(k => hay.includes(fold(k)))
  return { hit, missing: unique.filter(k => !hit.includes(k)) }
}

/** Split text into plain and keyword parts for highlighting. */
export function markKeywords(text: string, keywords: string[]): Array<{ text: string; mark: boolean }> {
  const words = keywords.map(k => k.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
  if (!words.length) return [{ text, mark: false }]
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu')
  return text.split(re).filter(Boolean).map(part => ({ text: part, mark: words.some(w => fold(w) === fold(part)) }))
}
