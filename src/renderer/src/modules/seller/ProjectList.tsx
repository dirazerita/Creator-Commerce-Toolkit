// Daftar proyek katalog + mulai impor / contoh katalog.
import { useState } from 'react'
import { FileSpreadsheet, FolderOpen, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { call, formatDateTime, useAsync } from '@/lib/api'
import { Alert, Badge, Button, Card, DropZone, EmptyState, Field, Input, Modal, Spinner, useAction } from '@/components/ui'
import { ConfirmModal } from './parts'
import { ImportModal, type ImportInitial } from './ImportModal'
import type { SellerProject, SellerProjectMeta } from './model'

export function ProjectList({ onOpen, onImported }: { onOpen: (id: string) => void; onImported: (p: SellerProject) => void }) {
  const act = useAction()
  const list = useAsync(() => call<SellerProjectMeta[]>('seller:listProjects'), [])
  const [importOpen, setImportOpen] = useState(false)
  const [initial, setInitial] = useState<ImportInitial>({})
  const [renaming, setRenaming] = useState<SellerProjectMeta | null>(null)
  const [newName, setNewName] = useState('')
  const [deleting, setDeleting] = useState<SellerProjectMeta | null>(null)
  const [sampleBusy, setSampleBusy] = useState(false)

  const startImport = (init: ImportInitial) => {
    setInitial(init)
    setImportOpen(true)
  }

  const makeSample = async () => {
    setSampleBusy(true)
    const r = await act(() => call<{ catalogPath: string; photoDir: string; count: number } | null>('seller:createSample'))
    setSampleBusy(false)
    if (r) startImport({ filePath: r.catalogPath, photoDir: r.photoDir, name: 'Contoh Katalog' })
  }

  const projects = list.data ?? []

  return (
    <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
      <div className="space-y-5">
        <Card title="Mulai dari katalog Excel/CSV" subtitle="Kolom: SKU, nama produk, kategori, modal, harga jual, stok, berat, foto, varian (+ manfaat, isi paket, cara pakai, catatan, harga campaign, diskon).">
          <DropZone
            title="Seret file katalog ke sini"
            description="Excel (.xlsx/.xls) atau CSV — atau klik untuk memilih file"
            onPaths={(p) => p[0] && startImport({ filePath: p[0] })}
            onBrowse={async () => {
              const f = await call<string[]>('dialog:openFiles', { title: 'Pilih file katalog', filters: [{ name: 'Katalog Excel/CSV', extensions: ['xlsx', 'xls', 'csv'] }] })
              if (f[0]) startImport({ filePath: f[0] })
            }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-brand-50/60 px-4 py-3">
            <Sparkles className="h-5 w-5 text-brand-600" />
            <div className="flex-1 text-sm">
              <p className="font-semibold text-slate-800">Baru pertama kali?</p>
              <p className="text-xs text-slate-500">Buat contoh katalog (5 produk) beserta foto contohnya, lalu langsung coba batch foto, judul, dan margin.</p>
            </div>
            <Button variant="primary" loading={sampleBusy} onClick={makeSample}>
              Buat contoh katalog
            </Button>
          </div>
        </Card>

        <Card title="Proyek katalog tersimpan" subtitle="Katalog disimpan lokal di komputer ini.">
          {list.loading && !list.data ? (
            <Spinner />
          ) : projects.length === 0 ? (
            <EmptyState icon={<FileSpreadsheet className="h-8 w-8" />} title="Belum ada proyek" description="Impor katalog atau buat contoh katalog untuk memulai." />
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {projects.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(p.id)}>
                    <div className="truncate text-sm font-semibold text-slate-800 hover:text-brand-700">{p.name}</div>
                    <div className="text-xs text-slate-500">Diubah {formatDateTime(p.updatedAt)}</div>
                  </button>
                  <Badge tone="blue">{p.skuCount} SKU</Badge>
                  <Button size="sm" variant="primary" icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={() => onOpen(p.id)}>
                    Buka
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Ganti nama"
                    onClick={() => {
                      setRenaming(p)
                      setNewName(p.name)
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" title="Hapus" onClick={() => setDeleting(p)}>
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-5">
        <Card title="Alur kerja">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Impor katalog dan periksa validasi (SKU kosong/dobel, harga kosong, foto tidak ditemukan).</li>
            <li>Batch foto: ukuran marketplace, latar putih/blur, frame promo, badge diskon, watermark, rename SKU.</li>
            <li>Buat judul & deskripsi dari template, cek batas karakter dan kata berisiko.</li>
            <li>Hitung margin per SKU, terapkan diskon campaign dengan aman.</li>
            <li>Ekspor CSV/Excel, folder foto per SKU, dan laporan perubahan.</li>
          </ol>
        </Card>
        <Alert tone="info" title="Batas modul">
          Aplikasi ini hanya mengolah katalog dan foto milik Anda sendiri: tidak mengambil data toko lain, tidak login akun marketplace, dan tidak mengunggah otomatis. Format unggah marketplace bisa berubah, jadi template ekspor bisa Anda sesuaikan. Selalu periksa harga sebelum mengunggah.
        </Alert>
      </div>

      <ImportModal
        open={importOpen}
        initial={initial}
        onClose={() => setImportOpen(false)}
        onDone={(p) => {
          setImportOpen(false)
          list.reload()
          onImported(p)
        }}
      />

      <Modal
        open={!!renaming}
        onClose={() => setRenaming(null)}
        title="Ganti nama proyek"
        footer={
          <>
            <Button onClick={() => setRenaming(null)}>Batal</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!renaming) return
                const ok = await act(() => call('seller:renameProject', renaming.id, newName), 'Nama proyek diganti.')
                if (ok) {
                  setRenaming(null)
                  list.reload()
                }
              }}
            >
              Simpan
            </Button>
          </>
        }
      >
        <Field label="Nama baru">
          <Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Field>
      </Modal>

      <ConfirmModal
        open={!!deleting}
        danger
        title="Hapus proyek?"
        confirmLabel="Hapus proyek"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return
          await act(() => call('seller:deleteProject', deleting.id), 'Proyek dihapus.')
          setDeleting(null)
          list.reload()
        }}
      >
        Proyek <b>{deleting?.name}</b> beserta riwayat harga dan backup katalognya akan dihapus dari aplikasi. File Excel asli, foto asli, dan foto hasil tidak ikut terhapus.
      </ConfirmModal>
    </div>
  )
}
