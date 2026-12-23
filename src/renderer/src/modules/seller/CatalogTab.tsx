// Tab Katalog: tabel produk dengan badge validasi, edit langsung, pilih baris, folder foto.
import { memo, useMemo, useState } from 'react'
import { FolderOpen, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import { call } from '@/lib/api'
import { Alert, Badge, Button, Card, Checkbox, Input, Segmented, Stat, cx, useAction } from '@/components/ui'
import { ConfirmModal, EditableCell, IssueBadge, Pager, PhotoZoom, Thumb, rp, scopeText, toNumOrNull, usePaged } from './parts'
import { ImportModal } from './ImportModal'
import { summarizeIssues, type Issue, type Product, type SellerProject } from './model'
import type { SellerProjectApi } from './useSellerProject'

type Filter = 'semua' | 'masalah' | 'tanpa_foto'

export function CatalogTab({ sp, issues, selected, setSelected }: { sp: SellerProjectApi; issues: Record<string, Issue[]>; selected: Set<string>; setSelected: (s: Set<string>) => void }) {
  const act = useAction()
  const project = sp.project!
  const products = project.data.products
  const [filter, setFilter] = useState<Filter>('semua')
  const [q, setQ] = useState('')
  const [zoom, setZoom] = useState<string | null>(null)
  const [reimport, setReimport] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const summary = useMemo(() => summarizeIssues(issues), [issues])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return products.filter((p) => {
      if (filter === 'masalah' && !issues[p.id]?.some((i) => i.level === 'error')) return false
      if (filter === 'tanpa_foto' && p.foto.length > 0) return false
      if (s && !`${p.sku} ${p.nama} ${p.kategori} ${p.varian}`.toLowerCase().includes(s)) return false
      return true
    })
  }, [products, issues, filter, q])
  const paged = usePaged(filtered, 100)

  const allPageSelected = paged.pageItems.length > 0 && paged.pageItems.every((p) => selected.has(p.id))
  const togglePage = (v: boolean) => {
    const next = new Set(selected)
    for (const p of paged.pageItems) v ? next.add(p.id) : next.delete(p.id)
    setSelected(next)
  }
  const toggle = (id: string, v: boolean) => {
    const next = new Set(selected)
    v ? next.add(id) : next.delete(id)
    setSelected(next)
  }

  const chooseDir = async () => {
    const d = await call<string[]>('dialog:openFiles', { title: 'Pilih folder foto produk', directory: true })
    if (!d[0]) return
    setBusy(true)
    await act(() => sp.run((p) => call<SellerProject>('seller:recheckPhotos', p, d[0])), 'Foto dicari ulang di folder baru.')
    setBusy(false)
  }
  const recheck = async () => {
    setBusy(true)
    await act(() => sp.run((p) => call<SellerProject>('seller:recheckPhotos', p)), 'Foto dicari ulang.')
    setBusy(false)
  }

  const withPhoto = products.filter((p) => p.foto.length > 0).length
  const missingPhoto = summary.byType['Foto tidak ditemukan'] ?? 0

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total SKU" value={products.length} />
        <Stat label="Baris bermasalah" value={<span className={summary.rowsWithError ? 'text-rose-600' : 'text-emerald-600'}>{summary.rowsWithError}</span>} hint={summary.warnings ? `${summary.warnings} catatan ringan` : 'semua baris lolos'} />
        <Stat label="SKU berfoto" value={`${withPhoto}/${products.length}`} />
        <Stat label="Foto tidak ditemukan" value={<span className={missingPhoto ? 'text-rose-600' : ''}>{missingPhoto}</span>} />
      </div>

      {summary.rowsWithError > 0 && (
        <Alert tone="warning" title="Periksa data sebelum lanjut">
          {Object.entries(summary.byType)
            .map(([k, v]) => `${k} (${v})`)
            .join(' · ')}
          . Klik sel untuk memperbaiki langsung, atau perbaiki di Excel lalu impor ulang.
        </Alert>
      )}

      <Card
        title="Katalog"
        subtitle={
          <span>
            Folder foto: <b className="font-mono">{project.data.photoDir || '(folder file katalog)'}</b>
          </span>
        }
        actions={
          <>
            <Button size="sm" icon={<FolderOpen className="h-3.5 w-3.5" />} loading={busy} onClick={chooseDir}>
              Ganti folder foto
            </Button>
            <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy} onClick={recheck}>
              Cari ulang foto
            </Button>
            <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setReimport(true)}>
              Impor ulang
            </Button>
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'semua', label: `Semua (${products.length})` },
              { value: 'masalah', label: `Bermasalah (${summary.rowsWithError})` },
              { value: 'tanpa_foto', label: `Tanpa foto (${products.length - withPhoto})` }
            ]}
          />
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari SKU, nama, kategori…" className="pl-8" />
          </div>
          <div className="flex-1" />
          {selected.size > 0 && (
            <>
              <Badge tone="brand">{selected.size} dipilih</Badge>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Batal pilih
              </Button>
              <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirmDelete(true)}>
                Hapus baris
              </Button>
            </>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="w-8 px-2 py-2">
                  <Checkbox checked={allPageSelected} onChange={togglePage} />
                </th>
                <th className="w-24 px-2 py-2">Status</th>
                <th className="w-16 px-2 py-2">Foto</th>
                <th className="w-32 px-2 py-2">SKU</th>
                <th className="px-2 py-2">Nama produk</th>
                <th className="w-32 px-2 py-2">Kategori</th>
                <th className="w-28 px-2 py-2">Varian</th>
                <th className="w-28 px-2 py-2 text-right">Modal</th>
                <th className="w-28 px-2 py-2 text-right">Harga jual</th>
                <th className="w-20 px-2 py-2 text-right">Stok</th>
                <th className="w-20 px-2 py-2">Berat</th>
              </tr>
            </thead>
            <tbody>
              {paged.pageItems.map((p) => (
                <CatalogRow key={p.id} p={p} issues={issues[p.id]} checked={selected.has(p.id)} onCheck={toggle} onEdit={sp.updateProduct} onZoom={setZoom} />
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-400">Tidak ada baris yang cocok.</p>}
          <Pager page={paged.page} pages={paged.pages} setPage={paged.setPage} total={filtered.length} start={paged.start} count={paged.pageItems.length} />
        </div>
        <p className="mt-2 text-xs text-slate-400">Klik sel untuk mengubah. Perubahan tersimpan otomatis. Arahkan kursor ke badge status untuk melihat detail masalah.</p>
      </Card>

      <PhotoZoom path={zoom} onClose={() => setZoom(null)} />
      <ImportModal
        open={reimport}
        initial={{ filePath: project.data.sourceFile || undefined, photoDir: project.data.photoDir, projectId: project.id, name: project.name }}
        onClose={() => setReimport(false)}
        onDone={(p) => {
          setReimport(false)
          sp.replace(p)
          setSelected(new Set())
        }}
      />
      <ConfirmModal
        open={confirmDelete}
        danger
        title="Hapus baris terpilih?"
        confirmLabel={`Hapus ${selected.size} baris`}
        busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setBusy(true)
          const r = await act(() => sp.run((p) => call<{ project: SellerProject; changed: number }>('seller:bulkEdit', p, { type: 'delete' }, [...selected])))
          setBusy(false)
          setConfirmDelete(false)
          if (r) {
            setSelected(new Set())
          }
        }}
      >
        {scopeText(selected.size, products.length)} akan dihapus dari proyek ini. Katalog dibackup otomatis sebelum dihapus, dan bisa dipulihkan di tab Ekspor → Backup.
      </ConfirmModal>
    </div>
  )
}

const CatalogRow = memo(function CatalogRow({
  p,
  issues,
  checked,
  onCheck,
  onEdit,
  onZoom
}: {
  p: Product
  issues?: Issue[]
  checked: boolean
  onCheck: (id: string, v: boolean) => void
  onEdit: (id: string, patch: Partial<Product>) => void
  onZoom: (path: string) => void
}) {
  const hasErr = (f: string) => issues?.some((i) => i.field === f && i.level === 'error')
  return (
    <tr className={cx('border-t border-slate-100', checked && 'bg-brand-50/50', issues?.some((i) => i.level === 'error') && !checked && 'bg-rose-50/40')}>
      <td className="px-2 py-1">
        <Checkbox checked={checked} onChange={(v) => onCheck(p.id, v)} />
      </td>
      <td className="px-2 py-1">
        <IssueBadge issues={issues} />
      </td>
      <td className="px-2 py-1">
        <div className="flex items-center gap-1" title={[...p.foto, ...p.fotoMissing.map((m) => `TIDAK DITEMUKAN: ${m}`)].join('\n')}>
          <Thumb path={p.foto[0]} size={36} onClick={p.foto[0] ? () => onZoom(p.foto[0]) : undefined} />
          {p.foto.length + p.fotoMissing.length > 1 && <span className={cx('text-[11px]', p.fotoMissing.length ? 'text-rose-600' : 'text-slate-400')}>{p.foto.length}/{p.foto.length + p.fotoMissing.length}</span>}
        </div>
      </td>
      <td className={cx('px-1 py-1 font-mono text-xs', hasErr('sku') && 'text-rose-700')}>
        <EditableCell value={p.sku} placeholder="SKU kosong" onSave={(v) => onEdit(p.id, { sku: v.trim() })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell value={p.nama} onSave={(v) => onEdit(p.id, { nama: v })} />
      </td>
      <td className="px-1 py-1 text-slate-600">
        <EditableCell value={p.kategori} onSave={(v) => onEdit(p.id, { kategori: v })} />
      </td>
      <td className="px-1 py-1 text-slate-600">
        <EditableCell value={p.varian} onSave={(v) => onEdit(p.id, { varian: v })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={p.modal} display={rp(p.modal)} onSave={(v) => onEdit(p.id, { modal: toNumOrNull(v) })} />
      </td>
      <td className={cx('px-1 py-1', hasErr('hargaJual') && 'text-rose-700')}>
        <EditableCell numeric value={p.hargaJual} display={rp(p.hargaJual)} placeholder="kosong" onSave={(v) => onEdit(p.id, { hargaJual: toNumOrNull(v) })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={p.stok} onSave={(v) => onEdit(p.id, { stok: toNumOrNull(v) === null ? null : Math.round(toNumOrNull(v)!) })} />
      </td>
      <td className="px-1 py-1 text-slate-600">
        <EditableCell value={p.berat} onSave={(v) => onEdit(p.id, { berat: v.trim() })} />
      </td>
    </tr>
  )
})
