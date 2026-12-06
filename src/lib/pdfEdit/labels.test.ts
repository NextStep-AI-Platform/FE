import { describe, expect, it } from 'vitest'
import { editedPdfName, groupByChange, isPdfUpload, jdMatch, markKeywords, pathLabel } from './labels'
import type { ChangeReport } from './index'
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

  it('groups field reports by the suggestion that caused them', () => {
    const r = (path: string, reason: ChangeReport['reason']) => ({ path, kind: 'replace', old: '', next: '', reason }) as ChangeReport
    const changes = [{ id: 'a', path: 'experience[0].bullets' }, { id: 'b', path: 'summary' }, { id: 'c', path: 'skills.technical' }]
    const groups = groupByChange([r('summary', 'applied'), r('experience[0].bullets[0]', 'applied'), r('experience[0].bullets[2]', 'unfit'),
      r('skills.technical[1]', 'ambiguous'), r('personal.title', 'applied')], changes)
    expect(groups.map(g => [g.change?.id ?? null, g.status, g.reports.length])).toEqual([
      ['a', 'partial', 2], ['b', 'applied', 1], ['c', 'none', 1], [null, 'applied', 1]])
  })

  it('matches JD keywords in the ATS text and marks them', () => {
    expect(jdMatch('Python  developer with AWS\nand Docker', ['python', 'AWS', 'Kubernetes', 'aws', ' '])).toEqual({ hit: ['python', 'aws'], missing: ['Kubernetes'] })
    expect(markKeywords('Built on AWS (C++)', ['aws', 'C++'])).toEqual([
      { text: 'Built on ', mark: false }, { text: 'AWS', mark: true }, { text: ' (', mark: false }, { text: 'C++', mark: true }, { text: ')', mark: false }])
  })
})
