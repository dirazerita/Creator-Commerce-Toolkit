// Tab Ekspor: CSV/Excel dengan template yang bisa diatur, folder foto per SKU, laporan perubahan, backup & pulihkan katalog.
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Download, FileSpreadsheet, FolderOpen, History, Images, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { call, formatDateTime, useAsync } from '@/lib/api'
import { Alert, Badge, Button, Card, Field, Input, Segmented, Select, useAction, useToast } from '@/components/ui'
import { isOverLimit, useLicense } from '@/components/LimitNotice'
import { ConfirmModal } from './parts'
import { BUILTIN_EXPORT_TEMPLATES, EXPORT_FIELDS, buildChangeReport, type BackupMeta, type ExportTemplate, type SellerConfig, type SellerProject } from './model'
import type { SellerProjectApi } from './useSellerProject'

export function ExportTab({ sp }: { sp: SellerProjectApi }) {
  const act = useAction()
  const toast = useToast()
  const lic = useLicense()
  const project = sp.project!
  const d = project.data
  const cfg = useAsync(() => call<SellerConfig>('seller:getConfig'), [])
  const userTemplates = cfg.data?.exportTemplates ?? []
  const templates = [...BUILTIN_EXPORT_TEMPLATES, ...userTemplates]
  const [templateId, setTemplateId] = useState(BUILTIN_EXPORT_TEMPLATES[0].id)
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx')
  const [lastFile, setLastFile] = useState<string>()
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState<ExportTemplate | null>(null)
  const [restoring, setRestoring] = useState<BackupMeta | null>(null)
  const over = isOverLimit(lic, 'skuPerProject', d.products.length)
  const template = templates.find((t) => t.id === templateId) ?? templates[0]
  const changes = useMemo(() => buildChangeReport(d), [d])
  const withPhotos = d.products.filter((p) => p.hasilFoto?.length).length

  const fieldOptions = useMemo(() => [...EXPORT_FIELDS.map((f) => ({ key: f.key, label: f.label, header: f.header })), ...d.extraColumns.map((c) => ({ key: `extra:${c.key}`, label: `Kolom katalog "${c.header}"`, header: c.header }))], [d.extraColumns])

  useEffect(() => {
    if (!templates.some((t) => t.id === templateId)) setTemplateId(BUILTIN_EXPORT_TEMPLATES[0].id)
  }, [templates, templateId])

  const safeName = project.name.replace(/[<>:"/\\|?*]/g, '').trim() || 'katalog'

  const exportCatalog = async () => {
    const file = await call<string | null>('dialog:saveFile', {
      title: 'Simpan ekspor katalog',
      defaultPath: `${safeName} - ${template.name.replace(/[<>:"/\\|?*()]/g, '').slice(0, 40).trim()}.${format}`,
      filters: [format === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: 'Excel', extensions: ['xlsx'] }]
    })
    if (!file) return
    setBusy('katalog')
    await sp.flush()
    const r = await act(() => call<string>('seller:exportCatalog', sp.latest(), template.id.startsWith('builtin:') ? template.id : template, file), 'Katalog diekspor.')
    setBusy(null)
    if (r) setLastFile(r)
  }

  const exportPhotos = async () => {
    const dir = await call<string[]>('dialog:openFiles', { title: 'Pilih folder tujuan foto per SKU', directory: true })
    if (!dir[0]) return
    setBusy('foto')
    const r = await act(() => call<{ dir: string; copied: number; skus: number; missing: string[] }>('seller:exportPhotos', sp.latest(), dir[0]))
    setBusy(null)
    if (r) {
      toast.success(`${r.copied} foto dari ${r.skus} SKU disalin ke folder per SKU.${r.missing.length ? ` ${r.missing.length} file hasil tidak ditemukan.` : ''}`)
      void call('app:openPath', r.dir)
    }
  }

  const exportChanges = async () => {
    const file = await call<string | null>('dialog:saveFile', { title: 'Simpan laporan perubahan', defaultPath: `${safeName} - laporan perubahan.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }, { name: 'CSV', extensions: ['csv'] }] })
    if (!file) return
    setBusy('laporan')
    await sp.flush()
    const r = await act(() => call<{ file: string; rows: number }>('seller:exportChangeReport', sp.latest(), file))
    setBusy(null)
    if (r) {
      toast.success(`Laporan perubahan disimpan (${r.rows} baris).`)
      setLastFile(r.file)
    }
  }

  const saveTemplates = async (list: ExportTemplate[], msg: string) => {
    const r = await act(() => call<SellerConfig>('seller:saveConfig', { exportTemplates: list }), msg)
    if (r) cfg.setData(r)
    return r
  }

  const saveDraft = async () => {
    if (!draft) return
    if (!draft.name.trim()) return toast.error('Nama template wajib diisi.')
    if (draft.columns.length === 0) return toast.error('Tambahkan minimal satu kolom.')
    const exists = userTemplates.some((t) => t.id === draft.id)
    const list = exists ? userTemplates.map((t) => (t.id === draft.id ? draft : t)) : [...userTemplates, draft]
    if (await saveTemplates(list, 'Template ekspor disimpan.')) {
      setTemplateId(draft.id)
      setDraft(null)
    }
  }

  const duplicate = (t: ExportTemplate) =>
    setDraft({ id: `user:${Date.now().toString(36)}`, name: t.builtin ? `${t.name.split(' (')[0]} (salinan)` : `${t.name} (salinan)`, columns: t.columns.map((c) => ({ ...c })) })

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Ekspor katalog olahan" subtitle="CSV/Excel berisi judul, deskripsi, harga campaign, margin, dan nama foto hasil.">
          <div className="space-y-3">
            <Field label="Template ekspor">
              <div className="flex gap-2">
                <Select value={template.id} onChange={(e) => setTemplateId(e.target.value)}>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.builtin ? '' : ' (buatan Anda)'}
                    </option>
                  ))}
                </Select>
                <Button title="Gandakan & ubah" icon={<Copy className="h-4 w-4" />} onClick={() => duplicate(template)}>
                  Atur
                </Button>
              </div>
            </Field>
            <div className="flex flex-wrap gap-1">
              {template.columns.map((c, i) => (
                <Badge key={`${c.field}-${i}`} tone="slate">
                  {c.header}
                </Badge>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <Segmented value={format} onChange={setFormat} options={[{ value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'csv', label: 'CSV' }]} />
              <Button variant="primary" icon={<Download className="h-4 w-4" />} loading={busy === 'katalog'} disabled={over} onClick={exportCatalog}>
                Ekspor katalog
              </Button>
            </div>
            {lastFile && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <FileSpreadsheet className="h-4 w-4" />
                <span className="min-w-0 flex-1 truncate font-mono">{lastFile}</span>
                <Button size="sm" variant="ghost" onClick={() => act(() => call('app:showItem', lastFile))}>
                  Tampilkan
                </Button>
              </div>
            )}
            <p className="text-xs text-slate-500">Format unggah massal tiap marketplace bisa berubah. Gunakan "Atur" untuk menyusun kolom dan nama header sesuai template terbaru dari marketplace Anda, lalu periksa harga sebelum mengunggah.</p>
          </div>
        </Card>

        <div className="space-y-5">
          <Card title="Folder foto per SKU" subtitle="Salin foto hasil batch ke folder baru: satu subfolder per SKU.">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={withPhotos ? 'blue' : 'slate'}>{withPhotos} SKU punya foto hasil</Badge>
              <Button icon={<Images className="h-4 w-4" />} loading={busy === 'foto'} disabled={withPhotos === 0 || over} onClick={exportPhotos}>
                Ekspor folder foto
              </Button>
              {d.photoOutputDir && (
                <Button variant="ghost" icon={<FolderOpen className="h-4 w-4" />} onClick={() => act(() => call('app:openPath', d.photoOutputDir))}>
                  Buka hasil batch terakhir
                </Button>
              )}
            </div>
            {withPhotos === 0 && <p className="mt-2 text-xs text-slate-400">Jalankan batch foto di tab Foto terlebih dahulu.</p>}
          </Card>

          <Card title="Laporan perubahan" subtitle="Perbandingan dengan data saat impor: harga, judul, deskripsi, foto, plus riwayat harga campaign.">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={changes.length ? 'amber' : 'slate'}>{changes.length} perubahan</Badge>
              <Button icon={<Download className="h-4 w-4" />} loading={busy === 'laporan'} disabled={over} onClick={exportChanges}>
                Ekspor laporan
              </Button>
            </div>
            {changes.length > 0 && (
              <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-slate-200 text-xs">
                <table className="w-full">
                  <tbody>
                    {changes.slice(0, 50).map((c, i) => (
                      <tr key={i} className="border-t border-slate-100 first:border-0">
                        <td className="px-2 py-1 font-mono">{c.SKU}</td>
                        <td className="px-2 py-1 text-slate-500">{c.Jenis}</td>
                        <td className="max-w-[160px] truncate px-2 py-1 text-slate-400 line-through" title={String(c.Sebelum)}>
                          {String(c.Sebelum)}
                        </td>
                        <td className="max-w-[200px] truncate px-2 py-1" title={String(c.Sesudah)}>
                          {String(c.Sesudah)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      {draft && (
        <Card
          title="Atur template ekspor"
          subtitle="Pilih kolom, urutkan, dan ganti nama header sesuai format marketplace."
          actions={
            <>
              {userTemplates.some((t) => t.id === draft.id) && (
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={async () => {
                    if (await saveTemplates(userTemplates.filter((t) => t.id !== draft.id), 'Template ekspor dihapus.')) setDraft(null)
                  }}
                >
                  Hapus template
                </Button>
              )}
              <Button size="sm" onClick={() => setDraft(null)}>
                Tutup
              </Button>
              <Button size="sm" variant="primary" icon={<Save className="h-3.5 w-3.5" />} onClick={saveDraft}>
                Simpan template
              </Button>
            </>
          }
        >
          <Field label="Nama template" className="mb-3 max-w-md">
            <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </Field>
          <div className="space-y-1.5">
            {draft.columns.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-6 text-right text-xs text-slate-400">{i + 1}</span>
                <Select
                  value={c.field}
                  className="w-72"
                  onChange={(e) => {
                    const f = fieldOptions.find((x) => x.key === e.target.value)
                    const cols = [...draft.columns]
                    cols[i] = { field: e.target.value, header: f?.header ?? c.header }
                    setDraft({ ...draft, columns: cols })
                  }}
                >
                  {fieldOptions.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
                <Input
                  value={c.header}
                  className="w-64"
                  placeholder="Nama header di file"
                  onChange={(e) => {
                    const cols = [...draft.columns]
                    cols[i] = { ...c, header: e.target.value }
                    setDraft({ ...draft, columns: cols })
                  }}
                />
                <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => setDraft({ ...draft, columns: move(draft.columns, i, i - 1) })}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" disabled={i === draft.columns.length - 1} onClick={() => setDraft({ ...draft, columns: move(draft.columns, i, i + 1) })}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, columns: draft.columns.filter((_, j) => j !== i) })}>
                  <X className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              </div>
            ))}
          </div>
          <Button className="mt-3" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setDraft({ ...draft, columns: [...draft.columns, { field: 'sku', header: 'SKU' }] })}>
            Tambah kolom
          </Button>
        </Card>
      )}

      <Card
        title={
          <span className="flex items-center gap-2">
            <History className="h-4 w-4" /> Backup katalog
          </span>
        }
        subtitle="Dibuat otomatis sebelum setiap perubahan massal (judul massal, ganti kata, campaign, hapus baris, impor ulang, pemulihan)."
        actions={
          <>
            <Button
              size="sm"
              icon={<FolderOpen className="h-3.5 w-3.5" />}
              onClick={() =>
                act(async () => {
                  const dir = await call<string>('seller:backupDir', project.id)
                  await call('app:openPath', dir)
                })
              }
            >
              Buka folder backup
            </Button>
            <Button
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={async () => {
                const f = await call<string[]>('dialog:openFiles', { title: 'Pilih file backup katalog', filters: [{ name: 'Backup katalog', extensions: ['json'] }] })
                if (f[0]) await act(() => sp.run((p) => call<SellerProject>('seller:restoreBackupFile', p, f[0])), 'Katalog dipulihkan dari file backup.')
              }}
            >
              Pulihkan dari file…
            </Button>
          </>
        }
      >
        {d.backups.length === 0 ? (
          <p className="text-sm text-slate-400">Belum ada backup. Backup dibuat otomatis sebelum perubahan massal.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <tbody>
                {d.backups.map((b) => (
                  <tr key={b.id} className="border-t border-slate-100 first:border-0">
                    <td className="w-36 px-3 py-1.5 text-xs text-slate-500">{formatDateTime(b.createdAt)}</td>
                    <td className="px-3 py-1.5">{b.reason}</td>
                    <td className="w-20 px-3 py-1.5 text-xs text-slate-500">{b.count} SKU</td>
                    <td className="w-28 px-3 py-1.5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setRestoring(b)}>
                        Pulihkan
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Alert tone="info" className="mt-3">
          Memulihkan backup mengganti isi katalog (produk, judul, deskripsi, harga). Katalog saat ini dibackup dulu, jadi pemulihan juga bisa dibatalkan.
        </Alert>
      </Card>

      <ConfirmModal
        open={!!restoring}
        title="Pulihkan backup?"
        confirmLabel="Pulihkan"
        onClose={() => setRestoring(null)}
        onConfirm={async () => {
          if (!restoring) return
          await act(() => sp.run((p) => call<SellerProject>('seller:restoreBackup', p, restoring.id)), 'Katalog dipulihkan.')
          setRestoring(null)
        }}
      >
        Katalog akan dikembalikan ke kondisi {restoring ? formatDateTime(restoring.createdAt) : ''} ({restoring?.reason}).
      </ConfirmModal>
    </div>
  )
}

function move<T>(arr: T[], from: number, to: number): T[] {
  const next = [...arr]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}
