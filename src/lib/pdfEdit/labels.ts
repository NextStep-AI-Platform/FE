/** Light helpers for the "PDF giữ bố cục gốc" UI; no PDF libraries here so they stay in the main bundle. */
import type { CvStructured } from '../../types/cvStructured'
import type { Reason } from './index'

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
