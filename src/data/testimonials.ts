/**
 * Nhận xét minh họa cho Landing/About.
 *
 * Nội dung do đội NextStep viết dựa trên các tính năng đang có trong sản phẩm.
 * Đây không phải đánh giá của người dùng thật: không dùng tên, ảnh hay dữ liệu
 * của tài khoản thật, và UI luôn gắn nhãn "Minh họa".
 */

export const TESTIMONIAL_FEATURES = [
  'Phân tích CV–JD',
  'Chỉnh sửa & xuất CV',
  'Gợi ý JD tự động',
  'Gợi ý việc làm',
  'Phỏng vấn giọng nói',
  'Gói & thanh toán',
] as const

export type TestimonialFeature = (typeof TESTIMONIAL_FEATURES)[number]

export interface Testimonial {
  id: string
  /** Ký hiệu viết tắt của persona minh họa, không phải tên người thật. */
  alias: string
  /** Mô tả persona: năm học, ngành, mục tiêu. */
  persona: string
  feature: TestimonialFeature
  content: string
  /** Chỉ có ở đánh giá thật của chính người dùng (1–5 sao). */
  rating?: number
  /** 'illustrative' (mặc định): nhận xét minh họa; 'own': đánh giá người dùng tự gửi trên thiết bị này. */
  source?: 'illustrative' | 'own'
}

export const TESTIMONIALS: Testimonial[] = [
  {
    id: 'cv-jd-analysis',
    alias: 'B. N.',
    persona: 'Sinh viên năm 4 · CNTT · Chuẩn bị thực tập Data',
    feature: 'Phân tích CV–JD',
    content:
      'Dán JD thực tập Data vào là thấy ngay điểm khớp, phần ATS và mấy keyword CV còn thiếu. Phần nhận xét kinh nghiệm nói rõ chỗ nào chưa đủ bằng chứng, nên mình biết phải bổ sung gì thay vì sửa mò.',
  },
  {
    id: 'cv-editor-export',
    alias: 'H. Đ.',
    persona: 'Sinh viên năm 3 · Hệ thống thông tin · Intern BA',
    feature: 'Chỉnh sửa & xuất CV',
    content:
      'Thích nhất là được duyệt từng gợi ý sửa: cái nào hợp thì nhận, cái nào không đúng với mình thì bỏ. Chọn mẫu xong xem trước bản PDF rồi mới tải, nên file nộp đi đúng như mình thấy trên màn hình.',
  },
  {
    id: 'auto-jd',
    alias: 'P. A.',
    persona: 'Sinh viên năm 4 · Quản trị kinh doanh · Tìm vị trí BD',
    feature: 'Gợi ý JD tự động',
    content:
      'Lúc chưa có JD cụ thể, mình để hệ thống gợi ý JD dựa trên CV rồi chọn một tin để phân tích luôn. Đỡ phải lục từng trang tuyển dụng chỉ để có một JD mẫu so sánh.',
  },
  {
    id: 'job-recommendations',
    alias: 'T. N.',
    persona: 'Sinh viên năm 3 · Kỹ thuật phần mềm · Fresher Backend',
    feature: 'Gợi ý việc làm',
    content:
      'Sau khi phân tích, tab Công việc phù hợp đưa ra các tin có link về trang gốc, ghi rõ nguồn, ngày đăng và hạn nộp. Tài khoản miễn phí cũng xem được, mình bấm thẳng sang trang tuyển dụng để nộp.',
  },
  {
    id: 'voice-interview',
    alias: 'K. L.',
    persona: 'Sinh viên năm 4 · Marketing · Phỏng vấn Content',
    feature: 'Phỏng vấn giọng nói',
    content:
      'Luyện phỏng vấn bằng giọng nói đúng kiểu có giờ chuẩn bị rồi mới trả lời. Mình được xem lại và sửa transcript trước khi chốt, cuối buổi có nhận xét cho từng câu nên biết câu nào trả lời còn lan man.',
  },
  {
    id: 'plans-payment',
    alias: 'M. T.',
    persona: 'Sinh viên năm 4 · Tài chính · Thực tập mùa hè',
    feature: 'Gói & thanh toán',
    content:
      'Dùng 3 lượt miễn phí mỗi tháng trước cho quen, thấy hợp thì mới nâng gói. Thanh toán bằng mã QR chuyển khoản, có mã đơn rõ ràng và trang tự cập nhật khi gói được kích hoạt.',
  },
]
