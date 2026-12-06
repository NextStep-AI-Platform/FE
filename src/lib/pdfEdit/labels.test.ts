import { describe, expect, it } from 'vitest'
import { editedPdfName, isPdfUpload, pathLabel } from './labels'
import { emptyCv } from '../cvStructured'

describe('pdfEdit labels', () => {
  it('names CV paths in Vietnamese', () => {
    expect(pathLabel('summary')).toBe('Tóm tắt')
    expect(pathLabel('experience[0].bullets[1]')).toBe('Kinh nghiệm 1 · Gạch đầu dòng 2')
    expect(pathLabel('personal.fullName')).toBe('Thông tin cá nhân · Họ tên')
    expect(pathLabel('skills.languages[0]')).toBe('Ngoại ngữ 1')
  })

  it('builds the download name and detects PDF uploads', () => {
    expect(editedPdfName({ ...emptyCv(), personal: { ...emptyCv().personal, fullName: 'Nguyễn Văn Đức' } })).toBe('CV-Nguyen-Van-Duc-da-sua.pdf')
    expect(editedPdfName(emptyCv())).toBe('CV-NextStep-da-sua.pdf')
    expect(isPdfUpload({ mode: 'file', mimeType: 'application/pdf' })).toBe(true)
    expect(isPdfUpload({ mode: 'file', fileName: 'cv.PDF' })).toBe(true)
    expect(isPdfUpload({ mode: 'file', fileName: 'cv.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })).toBe(false)
    expect(isPdfUpload({ mode: 'text' })).toBe(false)
    expect(isPdfUpload(undefined)).toBe(false)
  })
})
