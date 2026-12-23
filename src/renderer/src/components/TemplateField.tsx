// Pilih template dari perpustakaan lalu edit isinya; menampilkan chip variabel yang bisa disisipkan.
import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import type { LicenseState, Template, TemplateType } from '@shared/types'
import { TEMPLATE_VARIABLES } from '@shared/constants'
import { call } from '@/lib/api'
import { Field, Select, Textarea } from './ui'

export function TemplateField({
  type,
  label,
  value,
  onChange,
  variables,
  rows = 4,
  hint
}: {
  type: TemplateType
  label: string
  value: string
  onChange: (v: string) => void
  /** Kunci variabel yang relevan untuk ditampilkan sebagai chip. */
  variables?: string[]
  rows?: number
  hint?: string
}) {
  const [list, setList] = useState<Template[]>([])
  const [plan, setPlan] = useState<LicenseState['plan']>('gratis')
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    call<Template[]>('templates:list', type).then(setList).catch(() => setList([]))
    call<LicenseState>('license:state').then((s) => setPlan(s.plan)).catch(() => undefined)
  }, [type])

  const vars = TEMPLATE_VARIABLES.filter((v) => !variables || variables.includes(v.key))

  const insert = (key: string) => {
    const el = ref.current
    const token = `{${key}}`
    if (!el) return onChange(value + token)
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const next = value.slice(0, start) + token + value.slice(end)
    onChange(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }

  return (
    <Field label={label} hint={hint}>
      <div className="mb-1.5 flex gap-2">
        <Select
          value=""
          onChange={(e) => {
            const t = list.find((x) => x.id === e.target.value)
            if (t) onChange(t.content)
          }}
          className="h-8 py-1 text-xs"
        >
          <option value="">Pilih dari perpustakaan template…</option>
          {list.map((t) => (
            <option key={t.id} value={t.id} disabled={t.premium && plan === 'gratis'}>
              {t.premium ? '★ ' : ''}
              {t.name}
              {t.builtin ? '' : ' (buatan Anda)'}
              {t.premium && plan === 'gratis' ? ' — Pro' : ''}
            </option>
          ))}
        </Select>
      </div>
      <Textarea ref={ref} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      {vars.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {vars.map((v) => (
            <button key={v.key} type="button" onClick={() => insert(v.key)} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-brand-100 hover:text-brand-800" title={`${v.label}, contoh: ${v.example}`}>
              {`{${v.key}}`}
            </button>
          ))}
          {plan === 'gratis' && list.some((t) => t.premium) && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Lock className="h-3 w-3" /> Template premium tersedia di Pro/Studio
            </span>
          )}
        </div>
      )}
    </Field>
  )
}
