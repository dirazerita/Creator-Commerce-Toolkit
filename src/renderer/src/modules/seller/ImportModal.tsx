// Impor katalog Excel/CSV: pilih file, pemetaan kolom (ditebak otomatis), folder foto, nama proyek.
import { useEffect, useMemo, useState } from 'react'
import { FileSpreadsheet, FolderOpen } from 'lucide-react'
import { call, basename } from '@/lib/api'
import { Alert, Badge, Button, DropZone, Field, Input, Modal, Select, Spinner, useToast } from '@/components/ui'
import { CATALOG_FIELDS, columnKey, type ColumnMapping, type SellerProject, type SheetPreview } from './model'

export interface ImportInitial {
  filePath?: string
  photoDir?: string
  projectId?: string
  name?: string
}

const SHEET_FILTERS = [{ name: 'Katalog Excel/CSV', extensions: ['xlsx', 'xls', 'csv'] }]

export function ImportModal({ open, initial, onClose, onDone }: { open: boolean; initial: ImportInitial; onClose: () => void; onDone: (p: SellerProject) => void }) {
  const toast = useToast()
  const [filePath, setFilePath] = useState('')
  const [preview, setPreview] = useState<SheetPreview | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>({})
  const [photoDir, setPhotoDir] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string>()

  const inspect = async (file: string, sheet?: string) => {
    setLoading(true)
    setError(undefined)
    try {
      const p = await call<SheetPreview>('seller:inspectSheet', file, sheet)
      setFilePath(file)
      setPreview(p)
      setMapping(p.mapping)
      setName((n) => n || basename(file).replace(/\.[^.]+$/, ''))
    } catch (e) {
      setPreview(null)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setPreview(null)
    setError(undefined)
    setMapping({})
    setFilePath(initial.filePath ?? '')
    setPhotoDir(initial.photoDir ?? '')
    setName(initial.name ?? '')
    if (initial.filePath) void inspect(initial.filePath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial.filePath, initial.photoDir, initial.name])

  const browse = async () => {
    const files = await call<string[]>('dialog:openFiles', { title: 'Pilih file katalog', filters: SHEET_FILTERS })
    if (files[0]) void inspect(files[0])
  }
  const browseDir = async () => {
    const d = await call<string[]>('dialog:openFiles', { title: 'Pilih folder foto produk', directory: true })
    if (d[0]) setPhotoDir(d[0])
  }

  const mappedHeaders = new Set(Object.values(mapping).filter(Boolean))
  const extras = useMemo(() => (preview ? preview.headers.filter((h) => !mappedHeaders.has(h)) : []), [preview, mapping]) // eslint-disable-line react-hooks/exhaustive-deps
  const missingRequired = CATALOG_FIELDS.filter((f) => f.required && !mapping[f.key])
  const dupHeaders = Object.values(mapping).filter((h, i, arr) => h && arr.indexOf(h) !== i)

  const doImport = async () => {
    setImporting(true)
    try {
      const p = await call<SellerProject>('seller:importCatalog', { filePath, sheetName: preview?.sheetName, mapping, photoDir, name, projectId: initial.projectId })
      toast.success(`${p.data.products.length} SKU diimpor ke proyek "${p.name}".`)
      onDone(p)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setImporting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={initial.projectId ? 'Impor ulang katalog' : 'Impor katalog Excel/CSV'}
      footer={
        <>
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" disabled={!preview || missingRequired.length > 0 || dupHeaders.length > 0} loading={importing} onClick={doImport}>
            {initial.projectId ? 'Impor ulang (data lama dibackup)' : 'Impor & simpan sebagai proyek'}
          </Button>
        </>
      }
    >
      {!preview && !loading && (
        <DropZone title="Seret file katalog ke sini" description="Excel (.xlsx/.xls) atau CSV. Atau klik untuk memilih file." onBrowse={browse} onPaths={(p) => p[0] && void inspect(p[0])} />
      )}
      {loading && (
        <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Spinner /> Membaca file…
        </div>
      )}
      {error && (
        <Alert tone="error" title="File tidak bisa dibaca" className="mt-3">
          {error}
        </Alert>
      )}
      {preview && !loading && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span className="font-semibold text-slate-800">{basename(filePath)}</span>
            <Badge tone="blue">{preview.rowCount} baris</Badge>
            {preview.sheetNames.length > 1 && (
              <Select value={preview.sheetName} onChange={(e) => void inspect(filePath, e.target.value)} className="h-8 w-48 py-1 text-xs">
                {preview.sheetNames.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            )}
            <Button size="sm" variant="ghost" onClick={browse}>
              Ganti file
            </Button>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-600">Pemetaan kolom — sudah ditebak otomatis, periksa dan ubah bila perlu</p>
            <div className="max-h-[42vh] overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Kolom di file Anda</th>
                    <th className="px-3 py-2">Contoh isi (baris pertama)</th>
                  </tr>
                </thead>
                <tbody>
                  {CATALOG_FIELDS.map((f) => {
                    const h = mapping[f.key] ?? ''
                    const sample = h ? (preview.rows[0]?.[h] ?? '') : ''
                    return (
                      <tr key={f.key} className="border-t border-slate-100">
                        <td className="px-3 py-1.5 font-medium text-slate-700">
                          {f.label}
                          {f.required && <span className="text-rose-500"> *</span>}
                        </td>
                        <td className="px-3 py-1.5">
                          <Select value={h} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value || undefined }))} className="h-8 py-1 text-xs">
                            <option value="">— tidak ada —</option>
                            {preview.headers.map((x) => (
                              <option key={x} value={x}>
                                {x}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="max-w-[260px] truncate px-3 py-1.5 text-xs text-slate-500" title={sample}>
                          {sample || <span className="text-slate-300">—</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {missingRequired.length > 0 && (
              <Alert tone="warning" className="mt-2">
                Pilih kolom untuk: {missingRequired.map((f) => f.label).join(', ')}.
              </Alert>
            )}
            {dupHeaders.length > 0 && (
              <Alert tone="warning" className="mt-2">
                Kolom "{dupHeaders[0]}" dipakai untuk lebih dari satu data. Satu kolom hanya untuk satu data.
              </Alert>
            )}
            {extras.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                Kolom lain tetap disimpan dan bisa dipakai sebagai variabel template:{' '}
                {extras.slice(0, 12).map((h) => (
                  <code key={h} className="mr-1 rounded bg-slate-100 px-1 font-mono text-[11px]">{`{${columnKey(h)}}`}</code>
                ))}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Folder foto produk" hint="Isi kolom foto boleh nama file (dicari di folder ini) atau path lengkap; beberapa foto dipisah ; atau ,. Jika kolom foto kosong, foto dicocokkan dengan SKU (SKU.jpg, SKU-2.jpg).">
              <div className="flex gap-2">
                <Input value={photoDir} onChange={(e) => setPhotoDir(e.target.value)} placeholder="(sama dengan folder file katalog)" />
                <Button onClick={browseDir} icon={<FolderOpen className="h-4 w-4" />}>
                  Pilih
                </Button>
              </div>
            </Field>
            <Field label="Nama proyek">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Katalog Desember" />
            </Field>
          </div>
        </div>
      )}
    </Modal>
  )
}
