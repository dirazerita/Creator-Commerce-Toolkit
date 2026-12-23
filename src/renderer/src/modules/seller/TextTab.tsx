// Tab Judul & Deskripsi: generator dari template, batas karakter per platform, kata berisiko, edit massal.
import { memo, useMemo, useState } from 'react'
import { AlertTriangle, Plus, Replace, Save, Scissors, Trash2, Wand2 } from 'lucide-react'
import { call } from '@/lib/api'
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, NumberInput, Segmented, Select, Textarea, cx, useAction, useToast } from '@/components/ui'
import { TemplateField } from '@/components/TemplateField'
import { TEMPLATE_VARIABLES } from '@shared/constants'
import { EditableCell, Pager, scopeText, usePaged } from './parts'
import { availableVariables, checkTitle, findForbidden, generateTitle, parseWordList, type BulkOp, type Product, type SellerProject } from './model'
import type { SellerProjectApi } from './useSellerProject'

type Filter = 'semua' | 'lebih' | 'berisiko'

export function TextTab({ sp, selected }: { sp: SellerProjectApi; selected: Set<string> }) {
  const act = useAction()
  const toast = useToast()
  const project = sp.project!
  const d = project.data
  const products = d.products
  const ids = selected.size ? [...selected] : null
  const scope = scopeText(selected.size, products.length)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('semua')
  const [prefix, setPrefix] = useState('')
  const [suffix, setSuffix] = useState('')
  const [find, setFind] = useState('')
  const [rep, setRep] = useState('')
  const [target, setTarget] = useState<'judul' | 'deskripsi' | 'keduanya'>('judul')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wordsText, setWordsText] = useState(d.forbiddenWords.join('\n'))
  const [editDesc, setEditDesc] = useState<Product | null>(null)
  const [descDraft, setDescDraft] = useState('')
  const [newPlatform, setNewPlatform] = useState('')

  const words = d.forbiddenWords
  const limit = d.titleLimits[d.titlePlatform] ?? 0
  const builtinKeys = new Set(TEMPLATE_VARIABLES.map((v) => v.key))
  const extraVars = availableVariables(d.extraColumns).filter((v) => !builtinKeys.has(v.key))
  const sample = products[0]

  const rows = useMemo(
    () =>
      products.map((p) => {
        const title = p.judul || p.nama
        return { p, title, check: checkTitle(title, d.titleLimits, d.titlePlatform), risky: findForbidden(`${title}\n${p.deskripsi}`, words) }
      }),
    [products, d.titleLimits, d.titlePlatform, words]
  )
  const overCount = rows.filter((r) => r.check.over).length
  const riskyCount = rows.filter((r) => r.risky.length).length
  const filtered = rows.filter((r) => (filter === 'lebih' ? r.check.over : filter === 'berisiko' ? r.risky.length > 0 : true))
  const paged = usePaged(filtered, 100)

  const bulk = async (key: string, op: BulkOp, ok: (n: number) => string) => {
    setBusy(key)
    const r = await act(() => sp.run((p) => call<{ project: SellerProject; changed: number }>('seller:bulkEdit', p, op, ids)))
    setBusy(null)
    if (r) {
      if (r.changed) toast.success(ok(r.changed))
      else toast.info('Tidak ada yang berubah.')
    }
  }

  const insertVar = (field: 'titleTemplate' | 'descTemplate', key: string) => sp.updateData({ [field]: `${d[field]}{${key}}` })

  const saveWords = (text: string) => {
    setWordsText(text)
    sp.updateData({ forbiddenWords: parseWordList(text) })
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Template judul & deskripsi" subtitle={`Diterapkan ke ${scope}. Katalog dibackup otomatis sebelum perubahan massal.`}>
          <div className="space-y-4">
            <Field label="Nama toko (variabel {toko})">
              <Input value={d.storeName} onChange={(e) => sp.updateData({ storeName: e.target.value })} placeholder="mis. Glow Store" />
            </Field>
            <div>
              <TemplateField type="judul_produk" label="Template judul" rows={2} value={d.titleTemplate} onChange={(v) => sp.updateData({ titleTemplate: v })} variables={['nama_produk', 'varian', 'kategori', 'sku', 'berat', 'stok', 'harga', 'harga_coret', 'diskon', 'toko', 'tanggal']} />
              <VarChips vars={extraVars} onPick={(k) => insertVar('titleTemplate', k)} />
              {sample && (
                <p className="mt-1.5 rounded bg-slate-50 px-2 py-1 text-xs text-slate-600">
                  Contoh: <b>{generateTitle(sample, d.titleTemplate, { storeName: d.storeName }).text}</b>
                </p>
              )}
              <Button className="mt-2" variant="primary" icon={<Wand2 className="h-4 w-4" />} loading={busy === 'judul'} onClick={() => bulk('judul', { type: 'generateTitles', template: d.titleTemplate }, (n) => `${n} judul dibuat dari template.`)}>
                Buat judul ({scope})
              </Button>
            </div>
            <div>
              <TemplateField type="deskripsi" label="Template deskripsi" rows={8} value={d.descTemplate} onChange={(v) => sp.updateData({ descTemplate: v })} variables={['nama_produk', 'varian', 'kategori', 'sku', 'berat', 'harga', 'harga_coret', 'diskon', 'toko']} />
              <VarChips vars={extraVars} onPick={(k) => insertVar('descTemplate', k)} />
              <Button className="mt-2" variant="primary" icon={<Wand2 className="h-4 w-4" />} loading={busy === 'desk'} onClick={() => bulk('desk', { type: 'generateDescriptions', template: d.descTemplate }, (n) => `${n} deskripsi dibuat dari template.`)}>
                Buat deskripsi ({scope})
              </Button>
            </div>
            <Button size="sm" variant="ghost" icon={<Save className="h-3.5 w-3.5" />} onClick={() => act(() => call('seller:saveConfig', { titleTemplate: d.titleTemplate, descTemplate: d.descTemplate, storeName: d.storeName }), 'Template disimpan sebagai bawaan proyek baru.')}>
              Jadikan bawaan proyek baru
            </Button>
          </div>
        </Card>

        <div className="space-y-5">
          <Card title="Batas karakter & kata berisiko" actions={<Button size="sm" variant="ghost" icon={<Save className="h-3.5 w-3.5" />} onClick={() => act(() => call('seller:saveConfig', { titleLimits: d.titleLimits, forbiddenWords: d.forbiddenWords }), 'Disimpan sebagai bawaan.')}>Jadikan bawaan</Button>}>
            <div className="space-y-3">
              <Field label="Periksa judul untuk platform">
                <Select value={d.titlePlatform} onChange={(e) => sp.updateData({ titlePlatform: e.target.value })}>
                  {Object.keys(d.titleLimits).map((k) => (
                    <option key={k} value={k}>
                      {k} — maks {d.titleLimits[k]} karakter
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(d.titleLimits).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-2">
                    <span className="w-24 truncate text-xs font-semibold text-slate-600" title={k}>
                      {k}
                    </span>
                    <NumberInput value={v} min={10} max={1000} onChange={(n) => sp.updateData({ titleLimits: { ...d.titleLimits, [k]: n } })} suffix="kar" />
                    {Object.keys(d.titleLimits).length > 1 && (
                      <button
                        type="button"
                        title="Hapus platform"
                        className="text-slate-300 hover:text-rose-500"
                        onClick={() => {
                          const next = { ...d.titleLimits }
                          delete next[k]
                          sp.updateData({ titleLimits: next, titlePlatform: d.titlePlatform === k ? Object.keys(next)[0] : d.titlePlatform })
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Input value={newPlatform} onChange={(e) => setNewPlatform(e.target.value)} placeholder="Platform lain, mis. Blibli" />
                <Button
                  icon={<Plus className="h-4 w-4" />}
                  disabled={!newPlatform.trim()}
                  onClick={() => {
                    sp.updateData({ titleLimits: { ...d.titleLimits, [newPlatform.trim()]: 100 } })
                    setNewPlatform('')
                  }}
                >
                  Tambah
                </Button>
              </div>
              <Field label="Kata terlarang / berisiko (isi sendiri, satu per baris atau dipisah koma)" hint="Aplikasi hanya memberi peringatan; aturan tiap marketplace bisa berubah, periksa kebijakan terbaru.">
                <Textarea rows={3} value={wordsText} onChange={(e) => saveWords(e.target.value)} placeholder={'mis.\ntermurah\n100% ampuh'} />
              </Field>
            </div>
          </Card>

          <Card title="Edit massal" subtitle={`Berlaku untuk ${scope}. Pilih baris di tab Katalog untuk membatasi.`}>
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Kata di awal judul, mis. [PROMO]" />
                <Button disabled={!prefix.trim()} loading={busy === 'prefix'} onClick={() => bulk('prefix', { type: 'prefix', text: prefix }, (n) => `Kata ditambahkan di awal ${n} judul.`)}>
                  Tambah di awal
                </Button>
              </div>
              <div className="flex gap-2">
                <Input value={suffix} onChange={(e) => setSuffix(e.target.value)} placeholder="Kata di akhir judul, mis. Original" />
                <Button disabled={!suffix.trim()} loading={busy === 'suffix'} onClick={() => bulk('suffix', { type: 'suffix', text: suffix }, (n) => `Kata ditambahkan di akhir ${n} judul.`)}>
                  Tambah di akhir
                </Button>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="grid grid-cols-2 gap-2">
                  <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Cari kata" />
                  <Input value={rep} onChange={(e) => setRep(e.target.value)} placeholder="Ganti dengan (boleh kosong)" />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Segmented size="sm" value={target} onChange={setTarget} options={[{ value: 'judul', label: 'Judul' }, { value: 'deskripsi', label: 'Deskripsi' }, { value: 'keduanya', label: 'Keduanya' }]} />
                  <Checkbox checked={caseSensitive} onChange={setCaseSensitive} label="Huruf besar/kecil sama persis" />
                  <div className="flex-1" />
                  <Button icon={<Replace className="h-4 w-4" />} disabled={!find} loading={busy === 'replace'} onClick={() => bulk('replace', { type: 'replace', find, replace: rep, target, caseSensitive }, (n) => `Kata diganti di ${n} SKU.`)}>
                    Ganti semua
                  </Button>
                </div>
              </div>
              <Button icon={<Scissors className="h-4 w-4" />} disabled={!limit || overCount === 0} loading={busy === 'cut'} onClick={() => bulk('cut', { type: 'truncate', limit }, (n) => `${n} judul dipotong ke ${limit} karakter.`)}>
                Potong judul yang melebihi {limit} karakter ({overCount})
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <Card
        title="Judul & deskripsi per SKU"
        actions={
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'semua', label: `Semua (${rows.length})` },
              { value: 'lebih', label: `Melebihi batas (${overCount})` },
              { value: 'berisiko', label: `Kata berisiko (${riskyCount})` }
            ]}
          />
        }
      >
        {(overCount > 0 || riskyCount > 0) && (
          <Alert tone="warning" className="mb-3">
            {overCount > 0 && `${overCount} judul melebihi batas ${d.titlePlatform} (${limit} karakter). `}
            {riskyCount > 0 && `${riskyCount} SKU memuat kata dari daftar kata berisiko Anda.`}
          </Alert>
        )}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="w-32 px-2 py-2">SKU</th>
                <th className="px-2 py-2">Judul</th>
                <th className="w-28 px-2 py-2 text-right">Panjang</th>
                <th className="w-[30%] px-2 py-2">Deskripsi</th>
              </tr>
            </thead>
            <tbody>
              {paged.pageItems.map((r) => (
                <TextRow
                  key={r.p.id}
                  p={r.p}
                  title={r.title}
                  length={r.check.length}
                  limit={r.check.limit}
                  overPlatforms={r.check.overPlatforms}
                  risky={r.risky}
                  onEdit={sp.updateProduct}
                  onDesc={(p) => {
                    setEditDesc(p)
                    setDescDraft(p.deskripsi)
                  }}
                />
              ))}
            </tbody>
          </table>
          <Pager page={paged.page} pages={paged.pages} setPage={paged.setPage} total={filtered.length} start={paged.start} count={paged.pageItems.length} />
        </div>
      </Card>

      <Modal
        open={!!editDesc}
        wide
        onClose={() => setEditDesc(null)}
        title={`Deskripsi — ${editDesc?.sku ?? ''}`}
        footer={
          <>
            <Button onClick={() => setEditDesc(null)}>Batal</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (editDesc) sp.updateProduct(editDesc.id, { deskripsi: descDraft })
                setEditDesc(null)
              }}
            >
              Simpan
            </Button>
          </>
        }
      >
        <Textarea rows={16} value={descDraft} onChange={(e) => setDescDraft(e.target.value)} />
        <p className="mt-1 text-xs text-slate-400">{[...descDraft].length} karakter</p>
        {findForbidden(descDraft, words).length > 0 && (
          <Alert tone="warning" className="mt-2">
            Memuat kata berisiko: {findForbidden(descDraft, words).join(', ')}
          </Alert>
        )}
      </Modal>
    </div>
  )
}

function VarChips({ vars, onPick }: { vars: { key: string; label: string }[]; onPick: (k: string) => void }) {
  if (vars.length === 0) return null
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {vars.map((v) => (
        <button key={v.key} type="button" title={v.label} onClick={() => onPick(v.key)} className="rounded-md bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] text-violet-700 hover:bg-violet-100">
          {`{${v.key}}`}
        </button>
      ))}
    </div>
  )
}

const TextRow = memo(function TextRow({
  p,
  title,
  length,
  limit,
  overPlatforms,
  risky,
  onEdit,
  onDesc
}: {
  p: Product
  title: string
  length: number
  limit: number
  overPlatforms: string[]
  risky: string[]
  onEdit: (id: string, patch: Partial<Product>) => void
  onDesc: (p: Product) => void
}) {
  const over = limit > 0 && length > limit
  return (
    <tr className={cx('border-t border-slate-100 align-top', (over || risky.length > 0) && 'bg-amber-50/40')}>
      <td className="px-2 py-1.5 font-mono text-xs text-slate-600">{p.sku}</td>
      <td className="px-1 py-1">
        <EditableCell value={title} onSave={(v) => onEdit(p.id, { judul: v.replace(/\s+/g, ' ').trim() })} className="whitespace-normal" />
        {risky.length > 0 && (
          <div className="mt-0.5 flex items-center gap-1 px-1.5 text-[11px] text-amber-700">
            <AlertTriangle className="h-3 w-3" /> Kata berisiko: {risky.join(', ')}
          </div>
        )}
      </td>
      <td className="px-2 py-1.5 text-right">
        <Badge tone={over ? 'red' : overPlatforms.length ? 'amber' : 'green'}>
          {length}/{limit || '∞'}
        </Badge>
        {overPlatforms.length > 0 && <div className="mt-0.5 text-[10px] text-slate-400">lebih: {overPlatforms.join(', ')}</div>}
      </td>
      <td className="px-2 py-1.5">
        <button type="button" className="line-clamp-2 w-full whitespace-pre-line text-left text-xs text-slate-500 hover:text-brand-700" onClick={() => onDesc(p)} title="Klik untuk mengubah deskripsi">
          {p.deskripsi || <span className="text-slate-300">Belum ada deskripsi — klik untuk menulis atau pakai tombol "Buat deskripsi"</span>}
        </button>
      </td>
    </tr>
  )
})
