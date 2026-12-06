import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import CvRenderer from './CvRenderer'
import { CV_TEMPLATES, CV_TEMPLATE_CATEGORIES, SAMPLE_CV } from '../../data/cvTemplates'
import type { CvStructured } from '../../types/cvStructured'

const FULL_CV: CvStructured = {
  ...SAMPLE_CV,
  personal: { ...SAMPLE_CV.personal, links: ['github.com/nguyenvana'] },
  summary: 'Tóm tắt riêng biệt để kiểm tra',
  certifications: [{ name: 'AWS SAA', issuer: 'Amazon', year: '2024' }],
  awards: [{ title: 'Hackathon', year: '2023', description: 'Giải nhất' }],
}

const EMPTY_CV: CvStructured = {
  personal: { fullName: '', title: '', email: '', phone: '', location: '', links: [] },
  summary: '',
  experience: [],
  projects: [],
  education: [],
  skills: { technical: [], soft: [], languages: [] },
  certifications: [],
  awards: [],
}

const count = (html: string, text: string) => html.split(text).length - 1

describe('CvRenderer templates', () => {
  it('has unique template ids', () => {
    const ids = CV_TEMPLATES.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(CV_TEMPLATE_CATEGORIES.map(c => c.id))('category %s offers at least 3 templates', id => {
    expect(CV_TEMPLATES.filter(t => t.categories.includes(id)).length).toBeGreaterThanOrEqual(3)
  })

  it.each(CV_TEMPLATES.map(t => t.id))('%s renders every filled section exactly once', id => {
    const html = renderToStaticMarkup(<CvRenderer cv={FULL_CV} templateId={id} />)
    expect(count(html, 'Nguyễn Văn A')).toBe(1)
    expect(count(html, 'Tóm tắt riêng biệt để kiểm tra')).toBe(1)
    expect(count(html, 'github.com/nguyenvana')).toBe(1)
    for (const text of ['Công ty ABC', 'Đại học Bách Khoa', 'PostgreSQL', 'AWS SAA', 'Hackathon']) {
      expect(html).toContain(text)
    }
  })

  const AVATAR = 'data:image/jpeg;base64,QUJD'
  const RATED: CvStructured = {
    ...FULL_CV,
    personal: { ...FULL_CV.personal, avatar: AVATAR },
    skills: { ...FULL_CV.skills, levels: { PostgreSQL: 4 } },
  }

  it.each(CV_TEMPLATES.map(t => [t.id, t.atsFriendly] as const))('%s shows photo and ratings unless ATS-friendly', (id, ats) => {
    const html = renderToStaticMarkup(<CvRenderer cv={RATED} templateId={id} />)
    expect(count(html, AVATAR)).toBe(ats ? 0 : 1)
    expect(count(html, 'aria-label="4/5"')).toBe(ats ? 0 : 1)
  })

  it('split header keeps name and title in one block without a photo', () => {
    const html = renderToStaticMarkup(<CvRenderer cv={FULL_CV} templateId="legal-formal" />)
    expect(html).toMatch(/<div class="min-w-0"><h1[^>]*>Nguyễn Văn A<\/h1><p[^>]*>Backend Developer<\/p><\/div>/)
  })

  it.each(CV_TEMPLATES.map(t => t.id))('%s renders an empty CV without crashing', id => {
    expect(() => renderToStaticMarkup(<CvRenderer cv={EMPTY_CV} templateId={id} />)).not.toThrow()
  })
})
