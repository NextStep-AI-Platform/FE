import { describe, expect, it } from 'vitest'
import { buildPrintHtml, cvFileName } from './printCv'
import { ATS_EXPORT_LAYOUT } from './cvExportLayout'
import { CV_TEMPLATES, SAMPLE_CV } from '../data/cvTemplates'
import { emptyCv } from './cvStructured'

const AVATAR = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='

describe('printCv', () => {
  it('names the PDF after the person without diacritics', () => {
    expect(cvFileName({ ...emptyCv(), personal: { ...emptyCv().personal, fullName: 'Nguyễn Thị Đào' } })).toBe('CV-Nguyen-Thi-Dao')
    expect(cvFileName(emptyCv())).toBe('CV-NextStep')
  })

  it.each(CV_TEMPLATES.map(t => t.id))('renders a full A4 document for %s', id => {
    const cv = { ...SAMPLE_CV, personal: { ...SAMPLE_CV.personal, avatar: AVATAR } }
    const html = buildPrintHtml(cv, id, '<link rel="stylesheet" href="/assets/app.css">', 'https://example.test/')
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('@page { size: A4; margin: 0; }')
    expect(html).toContain('<base href="https://example.test/">')
    expect(html).toContain('/assets/app.css')
    expect(html).toContain('cv-print')
    expect(html).toContain(SAMPLE_CV.personal.fullName)
    for (const title of ['Kinh nghiệm', 'Học vấn', 'Kỹ năng']) expect(html).toContain(title)
    const template = CV_TEMPLATES.find(t => t.id === id)!
    if (template.photo !== 'none') expect(html).toContain(AVATAR)
    else expect(html).not.toContain(AVATAR)
  })

  it('escapes the title', () => {
    const cv = { ...emptyCv(), personal: { ...emptyCv().personal, fullName: '<b>A</b>' } }
    expect(buildPrintHtml(cv, 'ats-classic')).not.toContain('<title><b>')
  })
})

describe('ATS export layout map', () => {
  it('covers every on-screen template with one of the 4 server layouts', () => {
    expect(Object.keys(ATS_EXPORT_LAYOUT).sort()).toEqual(CV_TEMPLATES.map(t => t.id).sort())
    expect(new Set(Object.values(ATS_EXPORT_LAYOUT))).toEqual(new Set(['ats-classic', 'modern', 'fresher', 'it-pro']))
  })
})
