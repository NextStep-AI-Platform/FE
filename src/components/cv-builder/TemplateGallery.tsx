import { useState } from 'react'
import { Check } from 'lucide-react'
import { CV_TEMPLATES, CV_TEMPLATE_CATEGORIES, SAMPLE_CV, type CvTemplateCategory } from '../../data/cvTemplates'
import CvRenderer from './CvRenderer'

type Filter = 'all' | CvTemplateCategory

export default function TemplateGallery({ value, onChange, onNext }: {
  value: string
  onChange: (id: string) => void
  onNext: () => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const visible = filter === 'all' ? CV_TEMPLATES : CV_TEMPLATES.filter(t => t.categories.includes(filter))
  const chips: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: 'Tất cả', count: CV_TEMPLATES.length },
    ...CV_TEMPLATE_CATEGORIES.map(c => ({ ...c, count: CV_TEMPLATES.filter(t => t.categories.includes(c.id)).length })),
  ]

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5">
      <p className="text-ns-muted text-sm mb-3">Chọn một mẫu CV theo ngành. Bạn có thể đổi mẫu bất cứ lúc nào.</p>
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Lọc mẫu CV theo ngành">
        {chips.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={filter === c.id}
            onClick={() => setFilter(c.id)}
            className={`px-3 py-1 rounded-full text-xs border transition cursor-pointer ${
              filter === c.id
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-ns text-ns-secondary hover:border-blue-500/50'
            }`}
          >
            {c.label} <span className="opacity-60">{c.count}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {visible.map(t => {
          const active = t.id === value
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChange(t.id)}
              onDoubleClick={() => { onChange(t.id); onNext() }}
              className={`text-left rounded-xl border-2 overflow-hidden transition cursor-pointer ${
                active ? 'border-blue-500 shadow-lg' : 'border-ns hover:border-blue-500/40'
              }`}
            >
              <div className="h-56 overflow-hidden bg-slate-100 relative">
                <div className="absolute top-0 left-0 w-[285%] origin-top-left scale-[0.35] pointer-events-none">
                  <CvRenderer cv={SAMPLE_CV} templateId={t.id} className="!shadow-none !rounded-none" />
                </div>
                {t.atsFriendly && (
                  <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold">
                    ATS-friendly
                  </span>
                )}
                {active && (
                  <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center">
                    <Check size={14} />
                  </span>
                )}
              </div>
              <div className="p-3 bg-ns-card">
                <p className="text-ns-primary text-sm font-medium">{t.name}</p>
                <p className="text-ns-faint text-xs mt-0.5">{t.description}</p>
                <p className="text-ns-faint text-[11px] mt-1">
                  {t.categories.map(id => CV_TEMPLATE_CATEGORIES.find(c => c.id === id)?.label).join(' · ')}
                </p>
                {t.source && <p className="text-ns-faint text-[10px] mt-0.5 italic">Phỏng theo bố cục của {t.source}</p>}
              </div>
            </button>
          )
        })}
      </div>
      <div className="flex justify-end mt-6">
        <button type="button" onClick={onNext} className="btn-primary text-sm px-6">Tiếp tục</button>
      </div>
    </div>
  )
}
