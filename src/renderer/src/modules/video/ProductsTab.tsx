// Tab 2: data produk (CSV/Excel + pemetaan kolom), pasangkan video ke produk, generator caption & hashtag.
import { useMemo, useState } from 'react'
import { AlertTriangle, FileSpreadsheet, Plus, Trash2, Wand2 } from 'lucide-react'
import { PLATFORM_PRESETS, SHEET_EXTENSIONS, getPreset } from '@shared/constants'
import { matchByFileName } from '@shared/filename'
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Toggle, useAction, useToast } from '@/components/ui'
import { TemplateField } from '@/components/TemplateField'
import { call } from '@/lib/api'
import type { ProductColumnMap } from '../../../../main/modules/video/types'
import { PRODUCT_FIELD_LABEL, buildCaption, productKeys, rowsToProducts, templateVars } from '../../../../main/modules/video/logic'
import { CAPTION_VARS, fileName, usesProductVars, type Product, type ProbedVideo, type VideoEntry, type VideoSettings } from './common'

interface ImportResult {
  headers: string[]
  rows: Record<string, string>[]
  mapping: ProductColumnMap
  sheetName: string
}

const FIELDS = Object.keys(PRODUCT_FIELD_LABEL) as (keyof ProductColumnMap)[]

export function ProductsTab({
  entries,
  infos,
  products,
  setProducts,
  setEntries,
  settings,
  update
}: {
  entries: VideoEntry[]
  infos: Record<string, ProbedVideo>
  products: Product[]
  setProducts: (p: Product[]) => void
  setEntries: (fn: (prev: VideoEntry[]) => VideoEntry[]) => void
  settings: VideoSettings
  update: (fn: (s: VideoSettings) => VideoSettings) => void
}) {
  const act = useAction()
  const toast = useToast()
  const [imp, setImp] = useState<(ImportResult & { file: string }) | null>(null)
  const [map, setMap] = useState<ProductColumnMap | null>(null)
  const [manual, setManual] = useState<Omit<Product, 'id'>>({ nama: '', harga: '', komisi: '', link: '', toko: '', sku: '' })
  const [bulkProduct, setBulkProduct] = useState('')
  const [capVideo, setCapVideo] = useState('')
  const [capPreset, setCapPreset] = useState(settings.presets[0] ?? 'tiktok')

  const selected = entries.filter((e) => e.selected && infos[e.path]?.ok !== false)
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const needsProduct = usesProductVars(settings.caption.enabled ? settings.caption.template : '', settings.caption.enabled ? settings.caption.hashtagTemplate : '', settings.hook.enabled ? settings.hook.template : '')
  const withoutProduct = selected.filter((e) => !e.productId || !byId.has(e.productId))

  const importFile = () =>
    act(async () => {
      const files = await call<string[]>('dialog:openFiles', { title: 'Pilih file produk (CSV/Excel)', filters: [{ name: 'CSV / Excel', extensions: SHEET_EXTENSIONS.map((e) => e.slice(1)) }] })
      if (!files[0]) return
      const r = await call<ImportResult>('video:importProducts', files[0])
      setImp({ ...r, file: files[0] })
      setMap(r.mapping)
    })

  const applyImport = () => {
    if (!imp || !map) return
    if (!map.nama) {
      toast.error('Pilih kolom untuk Nama produk.')
      return
    }
    const list = rowsToProducts(imp.rows, map)
    if (!list.length) {
      toast.error('Tidak ada baris dengan nama produk.')
      return
    }
    const existing = new Map(products.map((p) => [p.id, p]))
    for (const p of list) existing.set(p.id, p)
    setProducts([...existing.values()])
    setImp(null)
    toast.success(`${list.length} produk diimpor.`)
  }

  const addManual = () => {
    if (!manual.nama.trim()) {
      toast.error('Nama produk wajib diisi.')
      return
    }
    const id = manual.sku.trim() ? `sku:${manual.sku.trim()}` : `manual:${Date.now()}`
    setProducts([...products.filter((p) => p.id !== id), { id, ...manual, nama: manual.nama.trim() }])
    setManual({ nama: '', harga: '', komisi: '', link: '', toko: '', sku: '' })
  }

  const autoMatch = () => {
    if (!products.length) return toast.error('Impor data produk terlebih dahulu.')
    const keys = products.map((p) => ({ keys: productKeys(p) }))
    let hit = 0
    const next = entries.map((e) => {
      if (e.productId && byId.has(e.productId)) return e
      const i = matchByFileName(fileName(e.path), keys)
      if (i < 0) return e
      hit++
      return { ...e, productId: products[i].id }
    })
    setEntries(() => next)
    if (hit) toast.success(`${hit} video dipasangkan otomatis dari nama file.`)
    else toast.info('Tidak ada nama file baru yang cocok dengan SKU/nama produk.')
  }

  const capEntry = selected.find((e) => e.path === capVideo) ?? selected[0]
  const capIndex = capEntry ? selected.indexOf(capEntry) + 1 : 1
  const capProduct = capEntry?.productId ? byId.get(capEntry.productId) : undefined
  const preset = getPreset(settings.presets.includes(capPreset) ? capPreset : (settings.presets[0] ?? 'tiktok'))
  const caption = buildCaption(settings.caption, preset, templateVars(capProduct, preset, { akun: settings.account.text }))
  const setCap = (patch: Partial<VideoSettings['caption']>) => update((s) => ({ ...s, caption: { ...s.caption, ...patch } }))

  return (
    <div className="space-y-4">
      <Card
        title="Data produk"
        subtitle="Kolom: nama, harga, komisi, link affiliate, toko (+ SKU/kode opsional). Satu produk bisa dipakai banyak video."
        actions={
          <>
            <Button size="sm" variant="primary" icon={<FileSpreadsheet className="h-3.5 w-3.5" />} onClick={importFile}>
              Impor CSV/Excel
            </Button>
            {products.length > 0 && (
              <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setProducts([])}>
                Hapus semua
              </Button>
            )}
          </>
        }
      >
        <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-7">
          <Input placeholder="Nama produk *" value={manual.nama} onChange={(e) => setManual({ ...manual, nama: e.target.value })} className="md:col-span-2" />
          <Input placeholder="Harga" value={manual.harga} onChange={(e) => setManual({ ...manual, harga: e.target.value })} />
          <Input placeholder="Komisi" value={manual.komisi} onChange={(e) => setManual({ ...manual, komisi: e.target.value })} />
          <Input placeholder="Toko" value={manual.toko} onChange={(e) => setManual({ ...manual, toko: e.target.value })} />
          <Input placeholder="Link affiliate" value={manual.link} onChange={(e) => setManual({ ...manual, link: e.target.value })} />
          <div className="flex gap-2">
            <Input placeholder="SKU" value={manual.sku} onChange={(e) => setManual({ ...manual, sku: e.target.value })} />
            <Button icon={<Plus className="h-4 w-4" />} onClick={addManual} title="Tambah produk" />
          </div>
        </div>
        {products.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada produk. Impor file atau tambahkan manual di atas. Data produk hanya disimpan di komputer ini.</p>
        ) : (
          <div className="max-h-64 overflow-auto rounded-lg border border-slate-100">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-3 py-2">Nama</th>
                  <th className="px-3 py-2">Harga</th>
                  <th className="px-3 py-2">Komisi</th>
                  <th className="px-3 py-2">Toko</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Link</th>
                  <th className="px-3 py-2">Video</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="max-w-[220px] truncate px-3 py-1.5 font-medium text-slate-800" title={p.nama}>
                      {p.nama}
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{p.harga}</td>
                    <td className="px-3 py-1.5 text-slate-600">{p.komisi}</td>
                    <td className="px-3 py-1.5 text-slate-600">{p.toko}</td>
                    <td className="px-3 py-1.5 font-mono text-xs text-slate-600">{p.sku}</td>
                    <td className="max-w-[160px] truncate px-3 py-1.5 text-xs text-slate-500" title={p.link}>
                      {p.link}
                    </td>
                    <td className="px-3 py-1.5 text-xs text-slate-500">{entries.filter((e) => e.productId === p.id).length}</td>
                    <td className="px-2">
                      <button type="button" title="Hapus produk" className="rounded p-1 text-rose-500 hover:bg-rose-50" onClick={() => setProducts(products.filter((x) => x.id !== p.id))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Pasangkan video dengan produk"
        subtitle="Otomatis dari nama file (SKU/kode atau nama produk) atau pilih manual per video."
        actions={
          <Button size="sm" icon={<Wand2 className="h-3.5 w-3.5" />} onClick={autoMatch} disabled={!products.length || !entries.length}>
            Cocokkan dari nama file
          </Button>
        }
      >
        {selected.length === 0 ? (
          <p className="text-sm text-slate-500">Pilih video di tab Video terlebih dahulu.</p>
        ) : (
          <>
            {products.length > 0 && (
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <Field label="Pasang satu produk ke semua video terpilih" className="min-w-[260px] flex-1">
                  <Select value={bulkProduct} onChange={(e) => setBulkProduct(e.target.value)}>
                    <option value="">Pilih produk…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nama}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  disabled={!bulkProduct}
                  onClick={() => {
                    const paths = new Set(selected.map((e) => e.path))
                    setEntries((prev) => prev.map((e) => (paths.has(e.path) ? { ...e, productId: bulkProduct } : e)))
                  }}
                >
                  Pasang ke {selected.length} video
                </Button>
              </div>
            )}
            {needsProduct && withoutProduct.length > 0 && (
              <Alert tone="warning" className="mb-3" title={`${withoutProduct.length} video belum punya produk`}>
                Template hook/caption memakai data produk. Variabel produk akan kosong atau memakai teks cadangan untuk video ini.
              </Alert>
            )}
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-100">
              <table className="w-full text-sm">
                <tbody>
                  {selected.map((e, i) => (
                    <tr key={e.path} className="border-t border-slate-100 first:border-0">
                      <td className="w-8 px-3 py-1.5 font-mono text-[11px] text-slate-400">{i + 1}</td>
                      <td className="max-w-[300px] truncate px-3 py-1.5 text-slate-800" title={e.path}>
                        {fileName(e.path)}
                      </td>
                      <td className="w-[45%] px-3 py-1.5">
                        <Select
                          value={e.productId && byId.has(e.productId) ? e.productId : ''}
                          onChange={(ev) => {
                            const v = ev.target.value || undefined
                            setEntries((prev) => prev.map((x) => (x.path === e.path ? { ...x, productId: v } : x)))
                          }}
                          className="h-8 py-1 text-xs"
                        >
                          <option value="">— Tanpa produk —</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nama}
                              {p.sku ? ` (${p.sku})` : ''}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="w-24 px-3 py-1.5">{(!e.productId || !byId.has(e.productId)) && <Badge tone="amber">Belum ada</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Caption & hashtag" subtitle="File caption .txt dibuat untuk tiap video hasil.">
          <div className="space-y-3">
            <Toggle checked={settings.caption.enabled} onChange={(v) => setCap({ enabled: v })} label="Buat file caption .txt" />
            {settings.caption.enabled && (
              <>
                <TemplateField type="caption" label="Template caption" value={settings.caption.template} onChange={(v) => setCap({ template: v })} variables={CAPTION_VARS} rows={6} />
                <TemplateField type="hashtag" label="Hashtag (per niche)" value={settings.caption.hashtagTemplate} onChange={(v) => setCap({ hashtagTemplate: v })} variables={[]} rows={2} hint="Pilih template hashtag niche dari perpustakaan atau tulis sendiri." />
                <Toggle checked={settings.caption.includePresetHashtags} onChange={(v) => setCap({ includePresetHashtags: v })} label="Tambahkan hashtag saran per platform" hint="Contoh TikTok: #tiktokshop #racuntiktok" />
                <Toggle checked={settings.caption.autoDisclosure} onChange={(v) => setCap({ autoDisclosure: v })} label="Tambahkan pengungkapan affiliate otomatis" hint="Hanya bila caption belum memuat kata seperti #affiliate, #iklan, atau 'link affiliate'." />
                {settings.caption.autoDisclosure && <Input value={settings.caption.disclosureText} onChange={(e) => setCap({ disclosureText: e.target.value })} />}
              </>
            )}
          </div>
        </Card>

        <Card
          title="Contoh caption"
          actions={
            <>
              <Select value={capEntry?.path ?? ''} onChange={(e) => setCapVideo(e.target.value)} className="h-8 w-48 py-1 text-xs">
                {selected.length === 0 && <option value="">Tanpa video</option>}
                {selected.map((e, i) => (
                  <option key={e.path} value={e.path}>
                    {i + 1}. {fileName(e.path)}
                  </option>
                ))}
              </Select>
              <Select value={preset.id} onChange={(e) => setCapPreset(e.target.value)} className="h-8 w-40 py-1 text-xs">
                {PLATFORM_PRESETS.filter((p) => settings.presets.includes(p.id)).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </>
          }
        >
          {!settings.caption.enabled ? (
            <p className="text-sm text-slate-500">Caption tidak dibuat.</p>
          ) : (
            <div className="space-y-2">
              <pre className="selectable max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-[inherit] text-sm text-slate-800">{caption.text || '(kosong)'}</pre>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <Badge tone={caption.overLimit ? 'red' : 'slate'}>
                  {caption.length}/{caption.limit} karakter
                </Badge>
                {caption.hasDisclosure ? <Badge tone="green">Ada pengungkapan affiliate</Badge> : <Badge tone="red">Belum ada pengungkapan affiliate</Badge>}
                {caption.disclosureAdded && <Badge tone="blue">Disclosure ditambahkan otomatis</Badge>}
                {capIndex > 0 && capProduct && <Badge tone="brand">{capProduct.nama}</Badge>}
              </div>
              {caption.missing.length > 0 && (
                <p className="flex items-center gap-1 text-xs text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" /> Variabel kosong: {caption.missing.map((m) => `{${m}}`).join(', ')}
                </p>
              )}
              {!caption.hasDisclosure && (
                <Alert tone="warning">Caption ini belum mengungkapkan bahwa konten mengandung link affiliate/komersial. Tambahkan pengungkapan agar sesuai aturan platform.</Alert>
              )}
              {caption.overLimit && <Alert tone="warning">Caption melebihi batas ±{caption.limit} karakter untuk {preset.label}. Persingkat template untuk platform ini.</Alert>}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={!!imp}
        onClose={() => setImp(null)}
        title="Cocokkan kolom file produk"
        wide
        footer={
          <>
            <Button onClick={() => setImp(null)}>Batal</Button>
            <Button variant="primary" onClick={applyImport}>
              Pakai {imp?.rows.length ?? 0} baris
            </Button>
          </>
        }
      >
        {imp && map && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              File <b>{fileName(imp.file)}</b> ({imp.sheetName}) — {imp.rows.length} baris. Kolom sudah ditebak otomatis; ubah bila nama header berbeda.
            </p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {FIELDS.map((f) => (
                <Field key={f} label={PRODUCT_FIELD_LABEL[f] + (f === 'nama' ? ' *' : '')}>
                  <Select value={map[f]} onChange={(e) => setMap({ ...map, [f]: e.target.value })}>
                    <option value="">— tidak dipakai —</option>
                    {imp.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
            <div className="overflow-auto rounded-lg border border-slate-100">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left font-semibold text-slate-500">
                  <tr>
                    {FIELDS.map((f) => (
                      <th key={f} className="px-2 py-1.5">
                        {PRODUCT_FIELD_LABEL[f]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {imp.rows.slice(0, 4).map((r, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      {FIELDS.map((f) => (
                        <td key={f} className="max-w-[160px] truncate px-2 py-1.5 text-slate-700">
                          {map[f] ? r[map[f]] : ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
