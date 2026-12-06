import { useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Camera, ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { MAX_AVATAR_LENGTH } from '../../lib/cvStructured'
import {
  emailWarning, moveKey, newKey, phoneWarning, pruneLevels, removeKeyAt, renameSkillLevel, syncKeys,
} from '../../lib/cvEditing'
import type {
  CvAward, CvCertification, CvEducation, CvExperience, CvProject, CvStructured,
} from '../../types/cvStructured'

type ListKey = 'experience' | 'projects' | 'education' | 'certifications' | 'awards'

const NEW_ITEM: { [K in ListKey]: () => CvStructured[K][number] } = {
  experience: (): CvExperience => ({ company: '', role: '', start: '', end: '', current: false, bullets: [] }),
  projects: (): CvProject => ({ name: '', role: '', tech: [], bullets: [] }),
  education: (): CvEducation => ({ school: '', degree: '', major: '', start: '', end: '', gpa: '' }),
  certifications: (): CvCertification => ({ name: '', issuer: '', year: '' }),
  awards: (): CvAward => ({ title: '', year: '', description: '' }),
}

const filled = (v: unknown): boolean =>
  typeof v === 'string' ? !!v.trim() : Array.isArray(v) ? v.some(filled) : v && typeof v === 'object' ? Object.values(v).some(filled) : false

/** CV form — nothing is required; empty sections are simply hidden in the CV. */
export default function CvForm({ value, onChange }: { value: CvStructured; onChange: (cv: CvStructured) => void }) {
  const update = <K extends keyof CvStructured>(key: K, v: CvStructured[K]) => onChange({ ...value, [key]: v })
  // One stable key per list item, so local input state (chips being typed) stays with its item.
  const keysRef = useRef<Partial<Record<ListKey, string[]>>>({})
  const keysOf = (key: ListKey) => (keysRef.current[key] = syncKeys(keysRef.current[key] ?? [], value[key].length))
  const updateItem = <K extends ListKey>(key: K, i: number, patch: Partial<CvStructured[K][number]>) =>
    update(key, value[key].map((it, j) => (j === i ? { ...it, ...patch } : it)) as CvStructured[K])
  const addItem = <K extends ListKey>(key: K) => {
    keysRef.current[key] = [...keysOf(key), newKey()]
    update(key, [...value[key], NEW_ITEM[key]()] as CvStructured[K])
  }
  const removeItem = <K extends ListKey>(key: K, i: number) => {
    keysRef.current[key] = removeKeyAt(keysOf(key), i)
    update(key, value[key].filter((_, j) => j !== i) as CvStructured[K])
  }
  const moveItem = <K extends ListKey>(key: K, i: number, dir: -1 | 1) => {
    const list = [...value[key]]
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    keysRef.current[key] = moveKey(keysOf(key), i, dir)
    update(key, list as CvStructured[K])
  }
  type SkillList = 'technical' | 'soft' | 'languages'
  const setSkillList = (list: SkillList, items: string[]) => {
    const skills = { ...value.skills, [list]: items }
    update('skills', { ...skills, levels: pruneLevels(skills.levels, [...skills.technical, ...skills.soft, ...skills.languages]) })
  }
  const renameSkill = (list: SkillList, items: string[], from: string, to: string) => {
    const skills = { ...value.skills, [list]: items, levels: renameSkillLevel(value.skills.levels, from, to) }
    update('skills', { ...skills, levels: pruneLevels(skills.levels, [...skills.technical, ...skills.soft, ...skills.languages]) })
  }
  const p = value.personal
  const setPersonal = (patch: Partial<CvStructured['personal']>) => update('personal', { ...p, ...patch })

  const itemControls = (key: ListKey, i: number) => (
    <div className="flex gap-1 shrink-0">
      <IconBtn label="Lên" onClick={() => moveItem(key, i, -1)}><ArrowUp size={14} /></IconBtn>
      <IconBtn label="Xuống" onClick={() => moveItem(key, i, 1)}><ArrowDown size={14} /></IconBtn>
      <IconBtn label="Xóa" onClick={() => removeItem(key, i)} danger><Trash2 size={14} /></IconBtn>
    </div>
  )

  return (
    <div className="space-y-3">
      <Accordion title="Thông tin cá nhân" done={filled(p)} defaultOpen>
        <AvatarInput value={p.avatar} onChange={avatar => setPersonal({ avatar })} />
        <Grid>
          <Field label="Họ và tên" value={p.fullName} onChange={v => setPersonal({ fullName: v })} />
          <Field label="Chức danh" value={p.title} onChange={v => setPersonal({ title: v })} placeholder="VD: Backend Developer" />
          <Field label="Email" type="email" value={p.email} onChange={v => setPersonal({ email: v })} warning={emailWarning(p.email)} />
          <Field label="Số điện thoại" type="tel" value={p.phone} onChange={v => setPersonal({ phone: v })} warning={phoneWarning(p.phone)} />
          <Field label="Địa điểm" value={p.location} onChange={v => setPersonal({ location: v })} />
        </Grid>
        <ChipInput label="Liên kết (LinkedIn, GitHub...)" value={p.links} onChange={v => setPersonal({ links: v })} />
      </Accordion>

      <Accordion title="Tóm tắt" done={filled(value.summary)}>
        <TextArea label="Giới thiệu ngắn" value={value.summary} onChange={v => update('summary', v)} rows={4} />
      </Accordion>

      <Accordion title="Kinh nghiệm làm việc" done={filled(value.experience)} count={value.experience.length}>
        {value.experience.map((e, i) => (
          <Item key={keysOf('experience')[i]} title={e.role || e.company || `Kinh nghiệm ${i + 1}`} controls={itemControls('experience', i)}>
            <Grid>
              <Field label="Công ty" value={e.company} onChange={v => updateItem('experience', i, { company: v })} />
              <Field label="Vị trí" value={e.role} onChange={v => updateItem('experience', i, { role: v })} />
              <Field label="Bắt đầu" value={e.start} onChange={v => updateItem('experience', i, { start: v })} placeholder="VD: 03/2023" />
              <Field label="Kết thúc" value={e.current ? '' : e.end} disabled={e.current}
                onChange={v => updateItem('experience', i, { end: v })} placeholder={e.current ? 'Hiện tại' : 'VD: 12/2024'} />
            </Grid>
            <label className="flex items-center gap-2 text-xs text-ns-secondary mb-2 cursor-pointer">
              <input type="checkbox" checked={e.current} onChange={ev => updateItem('experience', i, ev.target.checked ? { current: true, end: '' } : { current: false })} />
              Đang làm việc tại đây
            </label>
            <BulletsArea value={e.bullets} onChange={v => updateItem('experience', i, { bullets: v })} />
          </Item>
        ))}
        <AddBtn onClick={() => addItem('experience')}>Thêm kinh nghiệm</AddBtn>
      </Accordion>

      <Accordion title="Dự án" done={filled(value.projects)} count={value.projects.length}>
        {value.projects.map((pr, i) => (
          <Item key={keysOf('projects')[i]} title={pr.name || `Dự án ${i + 1}`} controls={itemControls('projects', i)}>
            <Grid>
              <Field label="Tên dự án" value={pr.name} onChange={v => updateItem('projects', i, { name: v })} />
              <Field label="Vai trò" value={pr.role} onChange={v => updateItem('projects', i, { role: v })} />
            </Grid>
            <ChipInput label="Công nghệ" value={pr.tech} onChange={v => updateItem('projects', i, { tech: v })} />
            <BulletsArea value={pr.bullets} onChange={v => updateItem('projects', i, { bullets: v })} />
          </Item>
        ))}
        <AddBtn onClick={() => addItem('projects')}>Thêm dự án</AddBtn>
      </Accordion>

      <Accordion title="Học vấn" done={filled(value.education)} count={value.education.length}>
        {value.education.map((ed, i) => (
          <Item key={keysOf('education')[i]} title={ed.school || `Học vấn ${i + 1}`} controls={itemControls('education', i)}>
            <Grid>
              <Field label="Trường" value={ed.school} onChange={v => updateItem('education', i, { school: v })} />
              <Field label="Bằng cấp" value={ed.degree} onChange={v => updateItem('education', i, { degree: v })} placeholder="VD: Cử nhân" />
              <Field label="Chuyên ngành" value={ed.major} onChange={v => updateItem('education', i, { major: v })} />
              <Field label="GPA" value={ed.gpa} onChange={v => updateItem('education', i, { gpa: v })} />
              <Field label="Bắt đầu" value={ed.start} onChange={v => updateItem('education', i, { start: v })} />
              <Field label="Kết thúc" value={ed.end} onChange={v => updateItem('education', i, { end: v })} />
            </Grid>
          </Item>
        ))}
        <AddBtn onClick={() => addItem('education')}>Thêm học vấn</AddBtn>
      </Accordion>

      <Accordion title="Kỹ năng" done={filled(value.skills)}>
        <ChipInput label="Chuyên môn" value={value.skills.technical} onChange={v => setSkillList('technical', v)}
          onRename={(v, from, to) => renameSkill('technical', v, from, to)} />
        <ChipInput label="Kỹ năng mềm" value={value.skills.soft} onChange={v => setSkillList('soft', v)}
          onRename={(v, from, to) => renameSkill('soft', v, from, to)} />
        <ChipInput label="Ngoại ngữ" value={value.skills.languages} onChange={v => setSkillList('languages', v)}
          onRename={(v, from, to) => renameSkill('languages', v, from, to)} />
        <SkillLevels
          skills={[...value.skills.technical, ...value.skills.soft, ...value.skills.languages]}
          levels={value.skills.levels ?? {}}
          onChange={levels => update('skills', { ...value.skills, levels })}
        />
      </Accordion>

      <Accordion title="Chứng chỉ" done={filled(value.certifications)} count={value.certifications.length}>
        {value.certifications.map((c, i) => (
          <Item key={keysOf('certifications')[i]} title={c.name || `Chứng chỉ ${i + 1}`} controls={itemControls('certifications', i)}>
            <Grid>
              <Field label="Tên chứng chỉ" value={c.name} onChange={v => updateItem('certifications', i, { name: v })} />
              <Field label="Đơn vị cấp" value={c.issuer} onChange={v => updateItem('certifications', i, { issuer: v })} />
              <Field label="Năm" value={c.year} onChange={v => updateItem('certifications', i, { year: v })} />
            </Grid>
          </Item>
        ))}
        <AddBtn onClick={() => addItem('certifications')}>Thêm chứng chỉ</AddBtn>
      </Accordion>

      <Accordion title="Giải thưởng / Hoạt động" done={filled(value.awards)} count={value.awards.length}>
        {value.awards.map((a, i) => (
          <Item key={keysOf('awards')[i]} title={a.title || `Mục ${i + 1}`} controls={itemControls('awards', i)}>
            <Grid>
              <Field label="Tên" value={a.title} onChange={v => updateItem('awards', i, { title: v })} />
              <Field label="Năm" value={a.year} onChange={v => updateItem('awards', i, { year: v })} />
            </Grid>
            <TextArea label="Mô tả" value={a.description} onChange={v => updateItem('awards', i, { description: v })} rows={2} />
          </Item>
        ))}
        <AddBtn onClick={() => addItem('awards')}>Thêm mục</AddBtn>
      </Accordion>
    </div>
  )
}

function Accordion({ title, done, count, defaultOpen = false, children }: {
  title: string; done: boolean; count?: number; defaultOpen?: boolean; children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border border-ns rounded-xl bg-ns-card">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center justify-between px-4 py-3 cursor-pointer">
        <span className="text-ns-primary text-sm font-medium">
          {title}{count ? <span className="text-ns-faint font-normal"> ({count})</span> : null}
        </span>
        <span className="flex items-center gap-2">
          <span className={`text-[10px] px-2 py-0.5 rounded-full ${done ? 'bg-green-500/15 text-green-500' : 'bg-ns-raised text-ns-faint'}`}>
            {done ? 'Đã điền' : 'Trống'}
          </span>
          <ChevronDown size={16} className={`text-ns-faint transition ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </div>
  )
}

function Item({ title, controls, children }: { title: string; controls: ReactNode; children: ReactNode }) {
  return (
    <div className="border border-ns rounded-lg p-3 bg-ns-page">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-ns-secondary text-xs font-medium truncate">{title}</p>
        {controls}
      </div>
      {children}
    </div>
  )
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">{children}</div>

function Field({ label, value, onChange, placeholder, disabled, type = 'text', warning }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean
  type?: 'text' | 'email' | 'tel'; warning?: string
}) {
  return (
    <label className="block">
      <span className="text-ns-secondary text-xs block mb-1">{label}</span>
      <input type={type} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        aria-invalid={warning ? true : undefined}
        className={`input-field text-sm py-1.5 disabled:opacity-50 ${warning ? '!border-amber-500/60' : ''}`} />
      {warning && <span className="text-amber-500 text-[11px] block mt-0.5">{warning}</span>}
    </label>
  )
}

function TextArea({ label, value, onChange, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <label className="block">
      <span className="text-ns-secondary text-xs block mb-1">{label}</span>
      <textarea value={value} rows={rows} onChange={e => onChange(e.target.value)} className="input-field text-sm resize-y" />
    </label>
  )
}

/** One bullet per line. Blank lines are only removed on submit (compactCv), so Enter keeps working. */
function BulletsArea({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <label className="block">
      <span className="text-ns-secondary text-xs block mb-1">Mô tả công việc (mỗi dòng một ý)</span>
      <textarea value={value.join('\n')} rows={4} onChange={e => onChange(e.target.value.split('\n'))}
        className="input-field text-sm resize-y" placeholder={'VD: Xây dựng REST API cho hệ thống đặt hàng\nTối ưu truy vấn giúp giảm thời gian phản hồi'} />
    </label>
  )
}

/** Chips: Enter/comma adds, clicking a chip edits it in place (a renamed skill keeps its level). */
function ChipInput({ label, value, onChange, onRename }: {
  label: string; value: string[]; onChange: (v: string[]) => void
  onRename?: (v: string[], from: string, to: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ index: number; original: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const commit = () => {
    const parts = draft.split(',').map(s => s.trim()).filter(Boolean)
    if (editing) {
      const next = [...value]
      next.splice(editing.index, 1, ...parts)
      const unique = Array.from(new Set(next))
      if (onRename && parts.length) onRename(unique, editing.original, parts[0])
      else onChange(unique)
      setEditing(null)
    } else if (parts.length) onChange(Array.from(new Set([...value, ...parts])))
    setDraft('')
  }
  const edit = (i: number) => {
    if (editing) return
    setEditing({ index: i, original: value[i] })
    setDraft(value[i])
    input.current?.focus()
  }
  return (
    <div>
      <span className="text-ns-secondary text-xs block mb-1">{label}</span>
      <div className="input-field flex flex-wrap gap-1.5 py-1.5 min-h-[38px]">
        {value.map((chip, i) => (
          <span key={`${chip}-${i}`} className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
            editing?.index === i ? 'bg-amber-500/20 text-amber-600' : 'bg-blue-600/15 text-blue-500'}`}>
            <button type="button" onClick={() => edit(i)} title="Bấm để sửa" className="cursor-text">{chip}</button>
            <button type="button" aria-label={`Xóa ${chip}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="cursor-pointer">
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          ref={input}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit() }
            if (e.key === 'Escape' && editing) { e.preventDefault(); e.stopPropagation(); setEditing(null); setDraft('') }
            if (e.key === 'Backspace' && !draft && value.length && !editing) onChange(value.slice(0, -1))
          }}
          onBlur={commit}
          placeholder={editing ? 'Sửa rồi Enter' : value.length ? '' : 'Gõ rồi Enter'}
          className="flex-1 min-w-[100px] bg-transparent outline-none text-sm"
        />
      </div>
    </div>
  )
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`p-1 rounded-md text-ns-faint cursor-pointer hover:bg-ns-raised ${danger ? 'hover:text-red-400' : 'hover:text-ns-primary'}`}>
      {children}
    </button>
  )
}

function AddBtn({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="w-full border border-dashed border-ns rounded-lg py-2 text-xs text-ns-muted hover:text-blue-500 hover:border-blue-500/50 flex items-center justify-center gap-1 cursor-pointer">
      <Plus size={14} /> {children}
    </button>
  )
}

const AVATAR_SIZE = 256

/** Center-crop to a square and shrink to a small JPEG so it fits in the CV JSON. */
async function toAvatarDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('decode'))
      el.src = url
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = AVATAR_SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx || !side) throw new Error('canvas')
    ctx.fillStyle = '#fff' // transparent PNGs would turn black in JPEG
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
    for (const q of [0.85, 0.7, 0.55, 0.4]) {
      const data = canvas.toDataURL('image/jpeg', q)
      if (data.length <= MAX_AVATAR_LENGTH) return data
    }
    throw new Error('too-large')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function AvatarInput({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const pick = async (file?: File) => {
    if (!file) return
    setError('')
    if (!file.type.startsWith('image/')) { setError('Vui lòng chọn một file ảnh.'); return }
    if (file.size > 10 * 1024 * 1024) { setError('Ảnh tối đa 10 MB.'); return }
    try { onChange(await toAvatarDataUrl(file)) } catch { setError('Không đọc được ảnh này, hãy thử ảnh khác.') }
  }
  return (
    <div className="flex items-center gap-3 mb-3">
      <button type="button" onClick={() => input.current?.click()} aria-label="Chọn ảnh đại diện"
        className="w-16 h-16 rounded-full overflow-hidden border border-ns bg-ns-raised flex items-center justify-center text-ns-faint cursor-pointer hover:border-blue-500/50 shrink-0">
        {value ? <img src={value} alt="" className="w-full h-full object-cover" /> : <Camera size={20} />}
      </button>
      <div className="min-w-0">
        <div className="flex gap-2">
          <button type="button" onClick={() => input.current?.click()} className="text-xs text-blue-500 hover:underline cursor-pointer">
            {value ? 'Đổi ảnh' : 'Thêm ảnh đại diện'}
          </button>
          {value && (
            <button type="button" onClick={() => onChange(undefined)} className="text-xs text-ns-faint hover:text-red-400 cursor-pointer">Xóa ảnh</button>
          )}
        </div>
        <p className="text-ns-faint text-[11px] mt-0.5">Không bắt buộc. Mẫu ATS-friendly sẽ không hiển thị ảnh.</p>
        {error && <p className="text-red-400 text-[11px] mt-0.5">{error}</p>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
        onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} />
    </div>
  )
}

const LEVEL_LABELS = ['Cơ bản', 'Khá', 'Tốt', 'Rất tốt', 'Thành thạo']

/** Optional 1–5 rating per skill; clicking the current level clears it. */
function SkillLevels({ skills, levels, onChange }: {
  skills: string[]; levels: Record<string, number>; onChange: (v: Record<string, number>) => void
}) {
  const unique = Array.from(new Set(skills.map(s => s.trim()).filter(Boolean)))
  if (!unique.length) return null
  const set = (skill: string, n: number) => {
    const next = { ...levels }
    if (next[skill] === n) delete next[skill]
    else next[skill] = n
    onChange(next)
  }
  return (
    <div>
      <span className="text-ns-secondary text-xs block mb-1">Mức độ (không bắt buộc, chỉ hiện ở mẫu có thanh kỹ năng)</span>
      <div className="space-y-1">
        {unique.map(skill => (
          <div key={skill} className="flex items-center justify-between gap-3">
            <span className="text-sm text-ns-primary truncate">{skill}</span>
            <div className="flex items-center gap-1 shrink-0" role="radiogroup" aria-label={`Mức độ ${skill}`}>
              {LEVEL_LABELS.map((label, i) => {
                const n = i + 1
                const on = (levels[skill] ?? 0) >= n
                return (
                  <button key={n} type="button" role="radio" aria-checked={levels[skill] === n} title={label} aria-label={label}
                    onClick={() => set(skill, n)}
                    className={`w-5 h-2.5 rounded-sm cursor-pointer transition ${on ? 'bg-blue-500' : 'bg-ns-raised hover:bg-blue-500/30'}`} />
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
