import { useMemo, useState } from 'react'
import { Copy, Download, FileText, Lock, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import type { LicenseState, Template, TemplateType } from '@shared/types'
import { TEMPLATE_TYPE_LABEL, TEMPLATE_VARIABLES } from '@shared/constants'
import { renderTemplate } from '@shared/template'
import { call, useAsync } from '@/lib/api'
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, useAction } from '@/components/ui'

const TYPES = Object.keys(TEMPLATE_TYPE_LABEL) as TemplateType[]
const SAMPLE = Object.fromEntries(TEMPLATE_VARIABLES.map((v) => [v.key, v.example]))

export default function Templates() {
  const [type, setType] = useState<TemplateType>('hook')
  const list = useAsync(() => call<Template[]>('templates:list'), [])
  const lic = useAsync(() => call<LicenseState>('license:state'), [])
  const [edit, setEdit] = useState<{ id?: string; type: TemplateType; name: string; content: string } | null>(null)
  const act = useAction()

  const items = useMemo(() => (list.data ?? []).filter((t) => t.type === type), [list.data, type])
  const preview = edit ? renderTemplate(edit.content, SAMPLE) : null

  return (
    <div>
      <PageHeader
        title="Template"
        description="Template hook, caption, judul klip, judul produk, deskripsi, dan hashtag. Gunakan variabel seperti {nama_produk} atau {harga|cadangan}."
        icon={<FileText className="h-5 w-5" />}
        actions={
          <>
            <Button icon={<Upload className="h-4 w-4" />} onClick={() => act(async () => { const n = await call<number | null>('templates:import'); list.reload(); return n }).then((n) => n !== undefined && n !== null && alert(`${n} template diimpor.`))}>
              Impor
            </Button>
            <Button icon={<Download className="h-4 w-4" />} onClick={() => act(() => call('templates:export', true))}>
              Ekspor buatan saya
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ type, name: '', content: '' })}>
              Template baru
            </Button>
          </>
        }
      />
      <Tabs value={type} onChange={setType} tabs={TYPES.map((t) => ({ value: t, label: TEMPLATE_TYPE_LABEL[t], badge: <span className="text-xs text-slate-400">{(list.data ?? []).filter((x) => x.type === t).length}</span> }))} />
      {items.length === 0 ? (
        <EmptyState title="Belum ada template jenis ini" action={<Button variant="primary" onClick={() => setEdit({ type, name: '', content: '' })}>Buat template</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((t) => {
            const locked = t.premium && lic.data?.plan === 'gratis'
            return (
              <Card
                key={t.id}
                title={
                  <span className="flex items-center gap-2">
                    {t.name}
                    {t.builtin ? <Badge>Bawaan</Badge> : <Badge tone="blue">Buatan saya</Badge>}
                    {t.premium && <Badge tone="violet">{locked && <Lock className="h-3 w-3" />}Premium</Badge>}
                  </span>
                }
                actions={
                  <>
                    <Button size="sm" variant="ghost" title="Gandakan" disabled={locked} onClick={() => act(() => call('templates:duplicate', t.id), 'Template digandakan.').then(list.reload)}>
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    {!t.builtin && (
                      <>
                        <Button size="sm" variant="ghost" title="Ubah" onClick={() => setEdit({ id: t.id, type: t.type, name: t.name, content: t.content })}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Hapus" onClick={() => confirm(`Hapus template "${t.name}"?`) && act(() => call('templates:delete', t.id), 'Template dihapus.').then(list.reload)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </>
                }
              >
                <pre className={`selectable max-h-44 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-600 ${locked ? 'blur-[2px]' : ''}`}>{t.content}</pre>
                {locked && <p className="mt-2 text-xs text-violet-700">Tersedia untuk paket Pro/Studio.</p>}
              </Card>
            )
          })}
        </div>
      )}

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Ubah template' : 'Template baru'}
        wide
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Batal</Button>
            <Button
              variant="primary"
              onClick={() =>
                edit &&
                act(async () => {
                  await call('templates:save', edit)
                  setEdit(null)
                  list.reload()
                }, 'Template disimpan.')
              }
            >
              Simpan
            </Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Field label="Nama template">
                <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="mis. Hook skincare" />
              </Field>
              <Field label="Jenis">
                <Select value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as TemplateType })}>
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TEMPLATE_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Isi template" hint={edit.type === 'hook' || edit.type === 'judul_klip' ? 'Satu baris = satu variasi (dirotasi).' : undefined}>
                <Textarea rows={10} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
              </Field>
              <div className="flex flex-wrap gap-1">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button key={v.key} type="button" title={v.label} onClick={() => setEdit({ ...edit, content: `${edit.content}{${v.key}}` })} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-brand-100">
                    {`{${v.key}}`}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-600">Pratinjau dengan data contoh</p>
              <pre className="selectable min-h-[200px] whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{preview?.text}</pre>
              {preview && preview.missing.length > 0 && <p className="mt-2 text-xs text-amber-700">Variabel tidak dikenal: {preview.missing.join(', ')}</p>}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
