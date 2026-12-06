import type { CSSProperties, ReactNode } from 'react'
import { Link2, Mail, MapPin, Phone, type LucideIcon } from 'lucide-react'
import type { CvStructured } from '../../types/cvStructured'
import { getTemplate, type CvSectionKey, type CvTemplateDef } from '../../data/cvTemplates'

type Slot = 'main' | 'side'
interface ContactItem { icon: LucideIcon; text: string }

/** Renders a CvStructured as a white "paper" (used in builder preview, improved CV tab and print). */
export default function CvRenderer({ cv, templateId, template, highlightPaths, className = '' }: {
  cv: CvStructured
  templateId?: string | null
  /** A template made at runtime (e.g. "Phong cách gốc"); wins over templateId. */
  template?: CvTemplateDef
  highlightPaths?: Set<string>
  className?: string
}) {
  const t = template ?? getTemplate(templateId)
  const compact = t.density === 'compact'
  const twoCol = t.layout === 'two-column'
  const sideHasBg = twoCol && t.sidebarStyle !== 'plain'
  const fullWidthHeader = (!twoCol || t.headerPlacement === 'top')
    && (t.headerStyle === 'banner' || t.headerStyle === 'band' || t.headerStyle === 'top-bar')
  // Full-bleed templates draw colored blocks to the paper edge, so padding moves inside.
  const bleed = sideHasBg || fullWidthHeader
  const pad = compact ? 'p-6' : 'p-8'
  const headFont = t.headingFont === 'serif' ? 'font-serif' : ''
  const hl = (path: string) => (highlightPaths?.has(path) ? 'cv-hl bg-amber-200/60 rounded' : '')
  // Dark sidebar → inverted text; tinted sidebar → chips need a contrasting background.
  const isInv = (slot: Slot) => slot === 'side' && twoCol && t.sidebarStyle === 'filled'
  const isTint = (slot: Slot) => slot === 'side' && twoCol && t.sidebarStyle === 'tinted'
  const muted = (inv: boolean) => (inv ? 'text-white/70' : 'text-slate-500')
  const sub = (inv: boolean) => (inv ? 'text-white/80' : 'text-slate-600')

  const titleClass = (inv: boolean) => {
    const base = 'text-xs font-bold uppercase tracking-wider'
    if (inv) return `${base} text-white border-b border-white/30 pb-1 mb-2`
    switch (t.sectionTitle) {
      case 'double': return `text-[13px] font-bold uppercase tracking-[0.15em] border-b-4 border-double ${t.accentBorder} pb-1 mb-2 ${t.accent}`
      case 'filled': return `${base} inline-block px-2 py-0.5 rounded text-white mb-2 ${t.accentBg}`
      case 'bar': return `${base} border-l-4 ${t.accentBorder} pl-2 mb-2 ${t.accent}`
      case 'plain': return 'text-[11px] font-semibold uppercase tracking-[0.25em] text-slate-500 mb-2'
      case 'line': return `text-[15px] font-semibold border-b ${t.accentBorder} pb-0.5 mb-2 ${t.accent}`
      case 'accent': return `text-[15px] font-semibold mb-1.5 ${t.accent}`
      default: return `${base} border-b border-slate-300 pb-1 mb-2 ${t.accent}`
    }
  }

  const Section = ({ title, inv = false, children }: { title: string; inv?: boolean; children: ReactNode }) => (
    <section className={`${compact ? 'mb-2.5' : 'mb-4'} break-inside-avoid`}>
      <h3 className={`${titleClass(inv)} ${headFont}`}>{title}</h3>
      {children}
    </section>
  )
  const Bullets = ({ items, path }: { items: string[]; path: string }) =>
    items.some(b => b.trim()) ? (
      <ul className={`list-disc pl-5 ${hl(path)}`}>
        {items.filter(b => b.trim()).map((b, j) => <li key={j}>{b}</li>)}
      </ul>
    ) : null
  const Chips = ({ items, path, slot }: { items: string[]; path: string; slot: Slot }) => {
    const chip = isInv(slot) ? 'bg-white/15 text-white' : isTint(slot) ? `bg-white/80 ${t.accent}` : `${t.accentTint} ${t.accent}`
    return (
      <div className={`flex flex-wrap gap-1 mt-0.5 mb-1.5 ${hl(path)}`}>
        {items.map((s, i) => <span key={i} className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${chip}`}>{s}</span>)}
      </div>
    )
  }
  // ── Skill ratings ─────────────────────────────────────────────────────────
  const levels = cv.skills.levels ?? {}
  const levelOf = (name: string) => {
    const n = Math.round(Number(levels[name]) || 0)
    return n >= 1 && n <= 5 ? n : 0
  }
  // A group switches to rated rows only when at least one of its skills has a level.
  const showLevels = (items: string[]) => t.skillLevel !== 'none' && items.some(name => levelOf(name) > 0)
  const Level = ({ n, slot, wide = false }: { n: number; slot: Slot; wide?: boolean }) => {
    const fill = isInv(slot) ? 'bg-white' : t.accentBg
    const track = isInv(slot) ? 'bg-white/25' : isTint(slot) ? 'bg-white/80' : 'bg-slate-200'
    const label = `${n}/5`
    if (t.skillLevel === 'dots') {
      return (
        <span className="flex gap-0.5 shrink-0" role="img" aria-label={label}>
          {[1, 2, 3, 4, 5].map(i => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= n ? fill : track}`} />)}
        </span>
      )
    }
    return (
      <span className={`block h-1.5 ${wide ? 'w-full mt-0.5' : 'w-16'} rounded-full overflow-hidden shrink-0 ${track}`} role="img" aria-label={label}>
        <span className={`block h-full rounded-full ${fill}`} style={{ width: `${n * 20}%` }} />
      </span>
    )
  }

  const period = (start: string, end: string, current = false) =>
    [start, current ? 'Hiện tại' : end].filter(Boolean).join(' – ')

  const timeline = t.experienceStyle === 'timeline'

  const render: Record<CvSectionKey, (slot: Slot) => ReactNode> = {
    summary: slot => cv.summary.trim() && (
      <Section title="Tóm tắt" inv={isInv(slot)}><p className={`whitespace-pre-line ${hl('summary')}`}>{cv.summary}</p></Section>
    ),
    experience: slot => cv.experience.length > 0 && (
      <Section title="Kinh nghiệm" inv={isInv(slot)}>
        <div className={timeline ? `ml-1 border-l-2 pl-4 ${t.accentBorder}` : ''}>
          {cv.experience.map((e, i) => (
            <div key={i} className={`relative ${compact ? 'mb-1.5' : 'mb-2'}`}>
              {timeline && (
                <span className={`absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${t.accentBg}`} />
              )}
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <span>{[e.role, e.company].filter(Boolean).join(' – ')}</span>
                <span className={`${muted(isInv(slot))} font-normal text-xs shrink-0`}>{period(e.start, e.end, e.current)}</span>
              </div>
              <Bullets items={e.bullets} path={`experience[${i}].bullets`} />
            </div>
          ))}
        </div>
      </Section>
    ),
    projects: slot => cv.projects.length > 0 && (
      <Section title="Dự án" inv={isInv(slot)}>
        {cv.projects.map((p, i) => (
          <div key={i} className={compact ? 'mb-1.5' : 'mb-2'}>
            <div className="font-semibold">{[p.name, p.role].filter(Boolean).join(' – ')}</div>
            {p.tech.length > 0 && (
              <p className={`text-xs ${sub(isInv(slot))} ${hl(`projects[${i}].tech`)}`}>Công nghệ: {p.tech.join(', ')}</p>
            )}
            <Bullets items={p.bullets} path={`projects[${i}].bullets`} />
          </div>
        ))}
      </Section>
    ),
    education: slot => cv.education.length > 0 && (
      <Section title="Học vấn" inv={isInv(slot)}>
        {cv.education.map((e, i) => (
          <div key={i} className="mb-1.5">
            <div className="flex flex-wrap justify-between gap-x-2">
              <span className="font-semibold">{e.school}</span>
              <span className={`${muted(isInv(slot))} text-xs shrink-0`}>{period(e.start, e.end)}</span>
            </div>
            <p className={sub(isInv(slot))}>{[e.degree, e.major, e.gpa && `GPA ${e.gpa}`].filter(Boolean).join(' · ')}</p>
          </div>
        ))}
      </Section>
    ),
    skills: slot => {
      const s = cv.skills
      const groups: [string, string[], string][] = [
        ['Chuyên môn', s.technical, 'skills.technical'],
        ['Kỹ năng mềm', s.soft, 'skills.soft'],
        ['Ngoại ngữ', s.languages, 'skills.languages'],
      ]
      if (!groups.some(([, items]) => items.length)) return null
      return (
        <Section title="Kỹ năng" inv={isInv(slot)}>
          {groups.map(([label, items, path]) => items.length > 0 && (
            t.skillStyle === 'chips' && !showLevels(items) ? (
              <div key={path}>
                <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted(isInv(slot))}`}>{label}</p>
                <Chips items={items} path={path} slot={slot} />
              </div>
            ) : showLevels(items) ? (
              <div key={path} className={`mb-1.5 ${hl(path)}`}>
                <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted(isInv(slot))}`}>{label}</p>
                <div className={slot === 'main' ? 'max-w-xs' : ''}>
                  {items.map((name, i) => (
                    // Narrow sidebars stack a full-width bar under the name so long names don't wrap.
                    slot === 'side' && t.skillLevel === 'bar' ? (
                      <div key={i} className="mb-1">
                        <span className="break-words">{name}</span>
                        {levelOf(name) > 0 && <Level n={levelOf(name)} slot={slot} wide />}
                      </div>
                    ) : (
                      <div key={i} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words">{name}</span>
                        {levelOf(name) > 0 && <Level n={levelOf(name)} slot={slot} />}
                      </div>
                    )
                  ))}
                </div>
              </div>
            ) : (
              <p key={path} className={hl(path)}><b>{label}:</b> {items.join(', ')}</p>
            )
          ))}
        </Section>
      )
    },
    certifications: slot => cv.certifications.length > 0 && (
      <Section title="Chứng chỉ" inv={isInv(slot)}>
        <ul className="list-disc pl-5">
          {cv.certifications.map((c, i) => <li key={i}>{[c.name, c.issuer, c.year].filter(Boolean).join(' – ')}</li>)}
        </ul>
      </Section>
    ),
    awards: slot => cv.awards.length > 0 && (
      <Section title="Giải thưởng / Hoạt động" inv={isInv(slot)}>
        <ul className="list-disc pl-5">
          {cv.awards.map((a, i) => <li key={i}>{[a.title, a.year, a.description].filter(Boolean).join(' – ')}</li>)}
        </ul>
      </Section>
    ),
  }
  const sections = (keys: CvSectionKey[], slot: Slot) =>
    keys.map(key => <div key={key}>{render[key](slot)}</div>)

  // ── Contact & header ──────────────────────────────────────────────────────
  const p = cv.personal
  const contactItems: ContactItem[] = [
    ...(p.email ? [{ icon: Mail, text: p.email }] : []),
    ...(p.phone ? [{ icon: Phone, text: p.phone }] : []),
    ...(p.location ? [{ icon: MapPin, text: p.location }] : []),
    ...p.links.filter(Boolean).map(text => ({ icon: Link2, text })),
  ]
  const contactText = contactItems.map(c => c.text).join(' · ')
  const showContact = !t.contactInSidebar

  const Contact = ({ color, stacked = false, centered = false, alignEnd = false }: {
    color: string; stacked?: boolean; centered?: boolean; alignEnd?: boolean
  }) => {
    if (!contactItems.length) return null
    if (!t.contactIcons && !stacked) return <p className={`text-xs ${color}`}>{contactText}</p>
    const flow = stacked
      ? `flex-col gap-0.5 ${alignEnd ? 'sm:items-end' : ''}`
      : `flex-wrap gap-x-3 gap-y-0.5 ${centered ? 'justify-center' : ''}`
    return (
      <div className={`flex text-xs ${color} ${flow}`}>
        {contactItems.map((c, i) => (
          <span key={i} className="inline-flex items-center gap-1 break-all">
            {t.contactIcons && <c.icon size={11} className="shrink-0" aria-hidden />}
            {c.text}
          </span>
        ))}
      </div>
    )
  }

  const avatar = t.photo !== 'none' && typeof p.avatar === 'string' && p.avatar.startsWith('data:image/') ? p.avatar : null
  const photo = (size: string, ring = 'ring-2 ring-white') => avatar && (
    <img src={avatar} alt="" className={`${size} object-cover shrink-0 ${ring} ${t.photo === 'circle' ? 'rounded-full' : 'rounded-lg'}`} />
  )
  /** Photo to the left of the header text (no-op without a photo). */
  const besidePhoto = (content: ReactNode, size = 'h-20 w-20', ring?: string) => avatar
    ? <div className="flex items-center gap-4">{photo(size, ring)}<div className="min-w-0 flex-1">{content}</div></div>
    // Always one wrapper element, so flex headers (split) keep name and title together.
    : <div className="min-w-0">{content}</div>

  const nameEl = (cls: string) => p.fullName && <h1 className={`font-bold ${headFont} ${cls}`}>{p.fullName}</h1>
  const titleEl = (cls: string) => p.title && <p className={`${cls} ${hl('personal.title')}`}>{p.title}</p>
  const summaryEl = t.summaryInHeader && cv.summary.trim() && (
    <p className={`mt-2 whitespace-pre-line ${hl('summary')}`}>{cv.summary}</p>
  )

  const renderHeader = (): ReactNode => {
    switch (t.headerStyle) {
      case 'banner':
        return (
          <header className={`${t.accentBg} px-8 py-6 text-white`}>
            {besidePhoto(<>
              {nameEl('text-2xl text-white')}
              {titleEl('text-white/90')}
              {showContact && <Contact color="text-white/80" />}
            </>)}
          </header>
        )
      case 'band':
        return (
          <header>
            <div className={`${t.accentTint} px-8 pt-7 pb-5`}>
              {besidePhoto(<>
                {nameEl(`text-3xl ${t.accent}`)}
                {titleEl('text-slate-600')}
              </>, 'h-24 w-24')}
              {summaryEl}
            </div>
            {showContact && contactItems.length > 0 && (
              <div className="px-8 py-2.5 border-b border-slate-200"><Contact color="text-slate-600" /></div>
            )}
          </header>
        )
      case 'top-bar':
        // Offset matches the main column of a left-sidebar bleed layout (1/3 sidebar + pl-3).
        return (
          <header>
            <div className={`${t.accentBg} text-white px-8 py-5 sm:pl-[calc(33.333%+0.75rem)] relative ${avatar ? 'sm:min-h-[8.5rem] sm:flex sm:flex-col sm:justify-center' : ''}`}>
              {avatar && (
                <div className="mb-3 sm:mb-0 sm:absolute sm:left-0 sm:w-1/3 sm:top-1/2 sm:-translate-y-1/2 sm:flex sm:justify-center">
                  {photo('h-24 w-24', 'ring-4 ring-white')}
                </div>
              )}
              {nameEl('text-3xl text-white')}
              {titleEl('text-white/85')}
            </div>
            {showContact && contactItems.length > 0 && (
              <div className="px-8 pt-3 sm:pl-[calc(33.333%+0.75rem)]"><Contact color="text-slate-600" /></div>
            )}
          </header>
        )
      case 'card':
        return (
          <header className={`${t.accentBg} text-white rounded-lg px-5 py-4 mb-4`}>
            {besidePhoto(<>
              {nameEl('text-2xl text-white')}
              {titleEl('text-white/90')}
            </>, 'h-16 w-16')}
            {showContact && contactItems.length > 0 && (
              <div className="mt-2 pt-2 border-t border-white/40"><Contact color="text-white/90" /></div>
            )}
          </header>
        )
      case 'block':
        return (
          <header className={`${t.accentBg} text-white px-6 py-6`}>
            {avatar && <div className="mb-3">{photo('h-24 w-24', 'ring-4 ring-white/40')}</div>}
            {nameEl('text-2xl text-white')}
            {titleEl('text-white/90 mb-2')}
            {showContact && <Contact color="text-white/90" stacked />}
          </header>
        )
      case 'split':
        return (
          <header className={`mb-4 pb-3 border-b-2 ${t.accentBorder} flex flex-wrap items-end justify-between gap-x-6 gap-y-2`}>
            {besidePhoto(<>
              {nameEl(`text-3xl ${t.accent}`)}
              {titleEl('text-slate-600')}
            </>, 'h-16 w-16', 'ring-0')}
            {showContact && <Contact color="text-slate-600" stacked alignEnd />}
          </header>
        )
      case 'center': {
        const inSidebar = twoCol && t.headerPlacement === 'sidebar'
        return (
          <header className={`${compact ? 'mb-3' : 'mb-4'} text-center`}>
            {avatar && <div className="flex justify-center mb-2">{photo('h-24 w-24', 'ring-0')}</div>}
            {nameEl(`text-3xl tracking-wide ${t.accent}`)}
            {titleEl('text-slate-600')}
            {showContact && (inSidebar
              ? contactItems.length > 0 && (
                <div className={`mt-3 border ${t.accentBorder} p-2 text-left`}><Contact color="text-slate-700" stacked /></div>
              )
              : <Contact color="text-slate-500" centered />)}
          </header>
        )
      }
      default:
        return (
          <header className={compact ? 'mb-3' : 'mb-4'}>
            {besidePhoto(<>
              {nameEl(`text-2xl ${t.accent}`)}
              {titleEl('text-slate-600')}
              {showContact && <Contact color="text-slate-500" />}
            </>, 'h-20 w-20', 'ring-0')}
          </header>
        )
    }
  }

  // ── Layout ────────────────────────────────────────────────────────────────
  const side: CvSectionKey[] = ['skills', 'education', 'certifications']
  const order = t.summaryInHeader ? t.sectionOrder.filter(k => k !== 'summary') : t.sectionOrder
  const header = renderHeader()

  let body: ReactNode
  if (!twoCol) {
    body = bleed
      ? <>{header}<div className={pad}>{sections(order, 'main')}</div></>
      : <>{header}{sections(order, 'main')}</>
  } else {
    const right = t.sidebarPosition === 'right'
    const grid = t.sidebarWidth ? 'sm:grid-cols-[var(--cv-cols)]' : right ? 'sm:grid-cols-[2fr_1fr]' : 'sm:grid-cols-[1fr_2fr]'
    const mainKeys = order.filter(k => !side.includes(k))
    const sideKeys = order.filter(k => side.includes(k))
    const inv = isInv('side')
    const contactSection = t.contactInSidebar && contactItems.length > 0 && (
      <Section title="Liên hệ" inv={inv}>
        {contactItems.map((c, i) => <p key={i} className={`break-words ${inv ? 'text-white/90' : ''}`}>{c.text}</p>)}
      </Section>
    )
    const topHeader = t.headerPlacement === 'top' ? header : null
    const sideHeader = t.headerPlacement === 'sidebar' ? header : null
    const mainHeader = t.headerPlacement === 'main' ? header : null
    // A 'block' header fills the sidebar width, every other sidebar header sits inside its padding.
    const sideHeaderOutside = t.headerStyle === 'block'

    if (!bleed) {
      const sideCol = (
        <div key="side">{sideHeader}{contactSection}{sections(sideKeys, 'side')}</div>
      )
      const mainCol = <div key="main">{mainHeader}{sections(mainKeys, 'main')}</div>
      body = (
        <>
          {topHeader}
          <div className={`grid grid-cols-1 ${grid} gap-6`}>{right ? [mainCol, sideCol] : [sideCol, mainCol]}</div>
        </>
      )
    } else {
      const sideBg = t.sidebarStyle === 'filled' ? `${t.accentBg} text-white`
        : t.sidebarStyle === 'tinted' ? t.accentTint : ''
      // A plain sidebar shares a white page with the main column, so split the gutter between them.
      const sidePad = sideHasBg ? pad : right ? 'py-6 pr-8 pl-3' : 'py-6 pl-8 pr-3'
      const mainPad = sideHasBg ? pad : right ? 'py-6 pl-8 pr-3' : 'py-6 pr-8 pl-3'
      const sideCol = (
        <aside key="side" className={sideBg}>
          {sideHeaderOutside && sideHeader}
          <div className={sidePad}>
            {!sideHeaderOutside && sideHeader}
            {contactSection}
            {sections(sideKeys, 'side')}
          </div>
        </aside>
      )
      const mainCol = <div key="main" className={mainPad}>{mainHeader}{sections(mainKeys, 'main')}</div>
      body = (
        <>
          {topHeader && (fullWidthHeader ? topHeader : <div className={compact ? 'px-6 pt-6' : 'px-8 pt-8'}>{topHeader}</div>)}
          <div className={`grid grid-cols-1 ${grid} min-h-full`}>{right ? [mainCol, sideCol] : [sideCol, mainCol]}</div>
        </>
      )
    }
  }

  const side0 = t.sidebarWidth ?? 0
  const rootStyle = (t.colors || side0 ? {
    ...(t.colors ? { '--cv-accent': t.colors.accent, '--cv-tint': t.colors.tint } : {}),
    ...(side0 ? { '--cv-cols': t.sidebarPosition === 'right' ? `${1 - side0}fr ${side0}fr` : `${side0}fr ${1 - side0}fr` } : {}),
  } : undefined) as CSSProperties | undefined

  return (
    <article
      className={[
        'cv-print bg-white text-slate-800 shadow-sm rounded-lg',
        compact ? 'text-[11.5px] leading-snug' : 'text-[13px] leading-relaxed',
        t.font === 'serif' ? 'font-serif' : '',
        bleed ? 'cv-bleed overflow-hidden' : pad,
        className,
      ].filter(Boolean).join(' ')}
      style={rootStyle}
    >
      {body}
    </article>
  )
}
