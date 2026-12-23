// Tab Foto: pengaturan batch foto, pratinjau sebelum-sesudah, mulai batch, progres & laporan.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Eye, FolderOpen, Image as ImageIcon, Play, RefreshCw, Save } from 'lucide-react'
import type { Job } from '@shared/types'
import { call, formatBytes, mediaUrl, useJob, basename } from '@/lib/api'
import { Alert, Badge, Button, Card, ColorInput, Field, Input, NumberInput, Segmented, Select, Slider, Spinner, Toggle, useAction, useToast } from '@/components/ui'
import { JobPanel } from '@/components/JobPanel'
import { isOverLimit, useLicense } from '@/components/LimitNotice'
import { PHOTO_PRESETS, effectiveDiscount, type Corner, type PhotoOptions, type PreviewResult, type SellerProject } from './model'
import type { SellerProjectApi } from './useSellerProject'

const CORNERS: { value: Corner; label: string }[] = [
  { value: 'kiri-atas', label: 'Kiri atas' },
  { value: 'kanan-atas', label: 'Kanan atas' },
  { value: 'kiri-bawah', label: 'Kiri bawah' },
  { value: 'kanan-bawah', label: 'Kanan bawah' }
]

function Section({ title, toggle, children }: { title: string; toggle?: ReactNode; children: ReactNode }) {
  return (
    <div className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h4>
        {toggle}
      </div>
      {children}
    </div>
  )
}

export function PhotoTab({ sp, selected }: { sp: SellerProjectApi; selected: Set<string> }) {
  const act = useAction()
  const toast = useToast()
  const lic = useLicense()
  const project = sp.project!
  const o = project.data.photo
  const products = project.data.products
  const set = (patch: Partial<PhotoOptions>) => sp.updateData({ photo: { ...o, ...patch } })
  const setFrame = (patch: Partial<PhotoOptions['frame']>) => set({ frame: { ...o.frame, ...patch } })
  const setBadge = (patch: Partial<PhotoOptions['badge']>) => set({ badge: { ...o.badge, ...patch } })
  const setWm = (patch: Partial<PhotoOptions['watermark']>) => set({ watermark: { ...o.watermark, ...patch } })

  // ---- Pratinjau ----
  const withPhotos = useMemo(() => products.filter((p) => p.foto.length > 0), [products])
  const [prevId, setPrevId] = useState<string>('')
  const [prevIdx, setPrevIdx] = useState(0)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [prevBusy, setPrevBusy] = useState(false)
  const [prevErr, setPrevErr] = useState<string>()
  const prevProduct = withPhotos.find((p) => p.id === prevId) ?? withPhotos[0]
  const prevPhoto = prevProduct?.foto[Math.min(prevIdx, (prevProduct?.foto.length ?? 1) - 1)]
  const reqId = useRef(0)

  const runPreview = async () => {
    if (!prevProduct || !prevPhoto) return
    const id = ++reqId.current
    setPrevBusy(true)
    try {
      const d = effectiveDiscount(prevProduct)
      const r = await call<PreviewResult>('seller:previewPhoto', prevPhoto, o, d > 0 ? Math.round(d) : null)
      if (id === reqId.current) {
        setPreview(r)
        setPrevErr(undefined)
      }
    } catch (e) {
      if (id === reqId.current) setPrevErr(e instanceof Error ? e.message : String(e))
    } finally {
      if (id === reqId.current) setPrevBusy(false)
    }
  }
  // Pratinjau otomatis diperbarui saat pengaturan berubah.
  const optsKey = JSON.stringify(o)
  useEffect(() => {
    const t = setTimeout(() => void runPreview(), 500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optsKey, prevPhoto])

  // ---- Batch ----
  const [scope, setScope] = useState<'semua' | 'terpilih'>('semua')
  const [starting, setStarting] = useState(false)
  const [keepDir, setKeepDir] = useState(false)
  const jobId = project.data.lastPhotoJobId
  const job = useJob(jobId)
  const applied = useRef(new Set<string>())
  const targets = scope === 'terpilih' && selected.size > 0 ? products.filter((p) => selected.has(p.id)) : products
  const targetsWithPhoto = targets.filter((p) => p.foto.length > 0)
  const over = isOverLimit(lic, 'skuPerProject', products.length)

  useEffect(() => {
    if (!job || (job.status !== 'selesai' && job.status !== 'dibatalkan')) return
    if (applied.current.has(job.id)) return
    applied.current.add(job.id)
    if (project.data.products.some((p) => p.hasilFoto?.some((f) => job.items.some((i) => i.outputs.includes(f))))) return
    void (async () => {
      try {
        const r = await sp.run((p) => call<{ project: SellerProject; updated: number }>('seller:applyBatchResult', p, job.id))
        if (r.updated) toast.success(`Foto hasil dicatat untuk ${r.updated} SKU.`)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e))
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status, job?.id])

  const start = async () => {
    setStarting(true)
    await sp.flush()
    const j = await act(() =>
      call<Job>('seller:startPhotoBatch', { project: sp.latest(), options: o, productIds: scope === 'terpilih' && selected.size ? [...selected] : null, outputDir: project.data.photoOutputDir && keepDir ? project.data.photoOutputDir : '' })
    )
    setStarting(false)
    if (j) sp.updateData({ lastPhotoJobId: j.id })
  }
  const pickLogo = async () => {
    const f = await call<string[]>('dialog:openFiles', { title: 'Pilih logo toko', filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
    if (f[0]) setWm({ logoPath: f[0], mode: 'logo', enabled: true })
  }
  const pickOutDir = async () => {
    const d = await call<string[]>('dialog:openFiles', { title: 'Pilih folder hasil foto', directory: true })
    if (d[0]) {
      sp.updateData({ photoOutputDir: d[0] })
      setKeepDir(true)
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <Card
        title="Pengaturan foto"
        actions={
          <Button size="sm" variant="ghost" icon={<Save className="h-3.5 w-3.5" />} onClick={() => act(() => call('seller:saveConfig', { photo: o }), 'Disimpan sebagai pengaturan bawaan untuk proyek baru.')}>
            Jadikan bawaan
          </Button>
        }
      >
        <div className="space-y-4">
          <Section title="Ukuran & latar">
            <div className="space-y-3">
              <Field label="Ukuran marketplace">
                <Select value={o.preset} onChange={(e) => set({ preset: e.target.value as PhotoOptions['preset'] })}>
                  {PHOTO_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {o.preset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Lebar (px)">
                    <NumberInput value={o.width} min={100} max={5000} onChange={(v) => set({ width: v })} />
                  </Field>
                  <Field label="Tinggi (px)">
                    <NumberInput value={o.height} min={100} max={5000} onChange={(v) => set({ height: v })} />
                  </Field>
                </div>
              )}
              <Field label="Cara menyesuaikan foto">
                <Segmented
                  value={o.fit}
                  onChange={(v) => set({ fit: v })}
                  options={[
                    { value: 'crop', label: 'Crop tengah' },
                    { value: 'putih', label: 'Latar putih' },
                    { value: 'blur', label: 'Latar blur' }
                  ]}
                />
              </Field>
              {o.fit === 'putih' && <ColorInput label="Warna latar" value={o.background} onChange={(v) => set({ background: v })} />}
            </div>
          </Section>

          <Section title="Frame promo campaign" toggle={<Toggle checked={o.frame.enabled} onChange={(v) => setFrame({ enabled: v })} />}>
            {o.frame.enabled ? (
              <div className="space-y-3">
                <Field label="Teks label (kosongkan untuk bingkai saja)">
                  <Input value={o.frame.label} onChange={(e) => setFrame({ label: e.target.value })} placeholder="12.12 SALE" maxLength={40} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <ColorInput label="Warna frame" value={o.frame.color} onChange={(v) => setFrame({ color: v })} />
                  <ColorInput label="Warna teks" value={o.frame.labelColor} onChange={(v) => setFrame({ labelColor: v })} />
                </div>
                <Slider label="Ketebalan bingkai" min={0.5} max={8} step={0.5} value={o.frame.thicknessPct} onChange={(v) => setFrame({ thicknessPct: v })} format={(v) => `${v}%`} />
                <Field label="Posisi label">
                  <Segmented size="sm" value={o.frame.position} onChange={(v) => setFrame({ position: v })} options={[{ value: 'atas', label: 'Atas' }, { value: 'bawah', label: 'Bawah' }]} />
                </Field>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Bingkai warna + label campaign, mis. "12.12 SALE".</p>
            )}
          </Section>

          <Section title="Badge diskon" toggle={<Toggle checked={o.badge.enabled} onChange={(v) => setBadge({ enabled: v })} />}>
            {o.badge.enabled ? (
              <div className="space-y-3">
                <Field label="Angka diskon">
                  <Segmented size="sm" value={o.badge.source} onChange={(v) => setBadge({ source: v })} options={[{ value: 'sku', label: 'Dari diskon tiap SKU' }, { value: 'tetap', label: 'Nilai tetap' }]} />
                </Field>
                {o.badge.source === 'tetap' ? (
                  <Field label="Diskon">
                    <NumberInput value={o.badge.value} min={1} max={99} suffix="%" onChange={(v) => setBadge({ value: v })} />
                  </Field>
                ) : (
                  <p className="text-xs text-slate-500">SKU tanpa diskon/harga campaign tidak diberi badge.</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Posisi">
                    <Select value={o.badge.position} onChange={(e) => setBadge({ position: e.target.value as Corner })}>
                      {CORNERS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Bentuk">
                    <Segmented size="sm" value={o.badge.shape} onChange={(v) => setBadge({ shape: v })} options={[{ value: 'lingkaran', label: 'Bulat' }, { value: 'kotak', label: 'Label' }]} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <ColorInput label="Warna badge" value={o.badge.color} onChange={(v) => setBadge({ color: v })} />
                  <ColorInput label="Warna teks" value={o.badge.textColor} onChange={(v) => setBadge({ textColor: v })} />
                </div>
                <Slider label="Ukuran" min={10} max={40} value={o.badge.sizePct} onChange={(v) => setBadge({ sizePct: v })} format={(v) => `${v}%`} />
              </div>
            ) : (
              <p className="text-xs text-slate-400">Tampilkan "-20%" di sudut foto.</p>
            )}
          </Section>

          <Section title="Watermark toko" toggle={<Toggle checked={o.watermark.enabled} onChange={(v) => setWm({ enabled: v })} />}>
            {o.watermark.enabled ? (
              <div className="space-y-3">
                <Segmented size="sm" value={o.watermark.mode} onChange={(v) => setWm({ mode: v })} options={[{ value: 'logo', label: 'Logo' }, { value: 'teks', label: 'Teks nama toko' }]} />
                {o.watermark.mode === 'logo' ? (
                  <div className="flex items-center gap-2">
                    {o.watermark.logoPath ? <img src={mediaUrl(o.watermark.logoPath)} className="h-10 w-10 rounded border border-slate-200 object-contain" alt="" /> : null}
                    <div className="min-w-0 flex-1 truncate text-xs text-slate-500">{o.watermark.logoPath ? basename(o.watermark.logoPath) : 'Belum ada logo (PNG transparan disarankan)'}</div>
                    <Button size="sm" onClick={pickLogo}>
                      Pilih logo
                    </Button>
                  </div>
                ) : (
                  <Input value={o.watermark.text} onChange={(e) => setWm({ text: e.target.value })} placeholder="mis. Glow Store" maxLength={40} />
                )}
                <Field label="Posisi">
                  <Select value={o.watermark.position} onChange={(e) => setWm({ position: e.target.value as PhotoOptions['watermark']['position'] })}>
                    {CORNERS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                    <option value="tengah">Tengah</option>
                  </Select>
                </Field>
                <Slider label="Ukuran" min={5} max={50} value={o.watermark.sizePct} onChange={(v) => setWm({ sizePct: v })} format={(v) => `${v}%`} />
                <Slider label="Transparansi" min={0.1} max={1} step={0.05} value={o.watermark.opacity} onChange={(v) => setWm({ opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
              </div>
            ) : (
              <p className="text-xs text-slate-400">Logo atau nama toko Anda sendiri di foto.</p>
            )}
          </Section>

          <Section title="Kompres & nama file">
            <div className="space-y-3">
              <Segmented size="sm" value={o.format} onChange={(v) => set({ format: v })} options={[{ value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WEBP' }]} />
              <Slider label="Kualitas" min={50} max={100} value={o.quality} onChange={(v) => set({ quality: v })} format={(v) => `${v}${v >= 90 ? ' (tajam)' : v <= 70 ? ' (kecil)' : ''}`} />
              <Toggle checked={o.rename} onChange={(v) => set({ rename: v })} label="Ganti nama berdasarkan SKU" hint="SKU.jpg, SKU-2.jpg, SKU-3.jpg …" />
              <Toggle checked={o.folderPerSku} onChange={(v) => set({ folderPerSku: v })} label="Satu folder per SKU" />
            </div>
          </Section>
        </div>
      </Card>

      <div className="space-y-5">
        <Card
          title="Pratinjau sebelum – sesudah"
          actions={
            <Button size="sm" icon={prevBusy ? <Spinner className="text-slate-500" /> : <RefreshCw className="h-3.5 w-3.5" />} onClick={runPreview} disabled={!prevPhoto}>
              Perbarui
            </Button>
          }
        >
          {withPhotos.length === 0 ? (
            <Alert tone="warning">Belum ada SKU dengan foto yang ditemukan. Periksa kolom foto atau folder foto di tab Katalog.</Alert>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap gap-2">
                <Select
                  value={prevProduct?.id ?? ''}
                  onChange={(e) => {
                    setPrevId(e.target.value)
                    setPrevIdx(0)
                  }}
                  className="w-80"
                >
                  {withPhotos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.nama}
                    </option>
                  ))}
                </Select>
                {prevProduct && prevProduct.foto.length > 1 && (
                  <Select value={prevIdx} onChange={(e) => setPrevIdx(Number(e.target.value))} className="w-32">
                    {prevProduct.foto.map((f, i) => (
                      <option key={f} value={i}>
                        Foto {i + 1}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              {prevErr && (
                <Alert tone="error" className="mb-3">
                  {prevErr}
                </Alert>
              )}
              <div className="grid grid-cols-2 gap-4">
                <figure>
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px]">
                    {prevPhoto && <img src={mediaUrl(prevPhoto)} className="max-h-full max-w-full object-contain" alt="Sebelum" />}
                  </div>
                  <figcaption className="mt-1.5 text-xs text-slate-500">
                    <b>Sebelum</b> · {prevPhoto ? basename(prevPhoto) : ''} {preview && preview.before === prevPhoto ? `· ${formatBytes(preview.beforeBytes)}` : ''}
                  </figcaption>
                </figure>
                <figure>
                  <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {preview ? <img src={mediaUrl(preview.after)} className="max-h-full max-w-full object-contain" alt="Sesudah" /> : <Eye className="h-8 w-8 text-slate-300" />}
                    {prevBusy && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/50">
                        <Spinner className="h-6 w-6" />
                      </div>
                    )}
                  </div>
                  <figcaption className="mt-1.5 text-xs text-slate-500">
                    <b>Sesudah</b> {preview ? `· ${preview.width}×${preview.height} · ${formatBytes(preview.bytes)}` : ''}
                  </figcaption>
                </figure>
              </div>
            </>
          )}
        </Card>

        <Card title="Proses batch foto" subtitle="Satu SKU diproses sebagai satu item. Foto yang gagal tidak menghentikan foto lain dan dicatat di laporan.">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                value={selected.size ? scope : 'semua'}
                onChange={setScope}
                options={[
                  { value: 'semua', label: `Semua SKU (${products.length})` },
                  ...(selected.size ? [{ value: 'terpilih' as const, label: `Terpilih (${selected.size})` }] : [])
                ]}
              />
              <span className="text-sm text-slate-600">
                <Badge tone="blue">{targetsWithPhoto.length} SKU berfoto</Badge>
                {targets.length > targetsWithPhoto.length && <span className="ml-2 text-xs text-amber-700">{targets.length - targetsWithPhoto.length} SKU tanpa foto dilewati</span>}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <ImageIcon className="h-3.5 w-3.5" />
              Folder hasil: <span className="font-mono">{keepDir && project.data.photoOutputDir ? project.data.photoOutputDir : 'otomatis (Folder hasil di Pengaturan › Foto Produk › nama proyek_tanggal)'}</span>
              <Button size="sm" variant="ghost" icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={pickOutDir}>
                Pilih folder
              </Button>
              {keepDir && (
                <Button size="sm" variant="ghost" onClick={() => setKeepDir(false)}>
                  Pakai otomatis
                </Button>
              )}
            </div>
            <Button variant="primary" size="lg" icon={<Play className="h-4 w-4" />} loading={starting} disabled={targetsWithPhoto.length === 0 || over || job?.status === 'proses' || job?.status === 'menunggu'} onClick={start}>
              Proses {targetsWithPhoto.length} SKU{scope === 'terpilih' && selected.size ? ' terpilih' : ''}
            </Button>
          </div>
        </Card>

        {job && (
          <JobPanel
            job={job}
            onRetry={(j) => {
              sp.updateData({ lastPhotoJobId: j.id })
            }}
          />
        )}
        {job && (job.status === 'selesai' || job.status === 'dibatalkan') && job.items.some((i) => i.status === 'gagal') && (
          <Alert tone="warning" title="Laporan foto gagal">
            {job.items.filter((i) => i.status === 'gagal').length} SKU punya foto yang gagal diproses. Detail tiap foto ada di file <b>laporan-foto-….csv</b> di folder hasil. Foto yang berhasil dari SKU tersebut tetap tersimpan; perbaiki foto lalu klik "Ulangi yang gagal".
          </Alert>
        )}
      </div>
    </div>
  )
}
