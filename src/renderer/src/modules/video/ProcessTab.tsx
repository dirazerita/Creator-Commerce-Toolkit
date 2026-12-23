// Tab 4: ringkasan, peringatan sebelum render, batas paket gratis, mulai batch, dan panel progres pekerjaan.
import { useMemo } from 'react'
import { FolderOpen, Play, RotateCcw, ShieldCheck } from 'lucide-react'
import type { Job } from '@shared/types'
import { getPreset } from '@shared/constants'
import { Alert, Badge, Button, Card, Field, Input, Stat, useAction } from '@/components/ui'
import { JobPanel } from '@/components/JobPanel'
import { LimitNotice, isOverLimit, useLicense } from '@/components/LimitNotice'
import { call, joinPath, useJob } from '@/lib/api'
import { buildCaption, templateVars } from '../../../../main/modules/video/logic'
import { usesProductVars, type Product, type ProbedVideo, type VideoEntry, type VideoSettings } from './common'

export function ProcessTab({
  entries,
  infos,
  products,
  settings,
  outputDir,
  setOutputDir,
  defaultOutputDir,
  jobId,
  setJobId,
  goTo
}: {
  entries: VideoEntry[]
  infos: Record<string, ProbedVideo>
  products: Product[]
  settings: VideoSettings
  outputDir: string
  setOutputDir: (v: string) => void
  defaultOutputDir: string
  jobId: string | null
  setJobId: (id: string | null) => void
  goTo: (tab: 'video' | 'produk' | 'tampilan') => void
}) {
  const act = useAction()
  const lic = useLicense()
  const job = useJob(jobId)
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const selected = entries.filter((e) => e.selected)
  const ready = selected.filter((e) => infos[e.path]?.ok)
  const broken = selected.filter((e) => infos[e.path] && !infos[e.path].ok)
  const checking = selected.filter((e) => !infos[e.path])
  const presets = settings.presets.map((id) => getPreset(id))

  const warnings = useMemo(() => {
    const w: { text: string; tab?: 'video' | 'produk' | 'tampilan' }[] = []
    const needsProduct = usesProductVars(settings.caption.enabled ? settings.caption.template : '', settings.caption.enabled ? settings.caption.hashtagTemplate : '', settings.hook.enabled ? settings.hook.template : '')
    const noProduct = ready.filter((e) => !e.productId || !byId.has(e.productId))
    if (needsProduct && noProduct.length) w.push({ text: `${noProduct.length} video belum dipasangkan dengan produk; variabel produk di hook/caption akan kosong.`, tab: 'produk' })
    if (settings.caption.enabled) {
      for (const p of presets) {
        const sampleProduct = ready.map((e) => (e.productId ? byId.get(e.productId) : undefined)).find(Boolean)
        const cap = buildCaption(settings.caption, p, templateVars(sampleProduct, p, { akun: settings.account.text }))
        if (!cap.hasDisclosure) w.push({ text: `Caption ${p.label} belum memuat pengungkapan affiliate/konten komersial.`, tab: 'produk' })
        if (cap.overLimit) w.push({ text: `Caption ${p.label} ±${cap.length} karakter, melebihi batas ±${cap.limit}.`, tab: 'produk' })
      }
    } else {
      w.push({ text: 'File caption .txt tidak dibuat (generator caption nonaktif).', tab: 'produk' })
    }
    if (settings.subtitle.enabled) {
      const noSrt = ready.filter((e) => !infos[e.path]?.srtPath).length
      if (noSrt) w.push({ text: `${noSrt} video tidak punya SRT bernama sama; diproses tanpa subtitle.`, tab: 'tampilan' })
    }
    if (settings.logo.enabled && !settings.logo.path) w.push({ text: 'Logo aktif tetapi file logo belum dipilih.', tab: 'tampilan' })
    const tooShort = ready.filter((e) => (infos[e.path]?.duration ?? 0) - settings.trimStart - settings.trimEnd < 0.5).length
    if (tooShort) w.push({ text: `${tooShort} video terlalu pendek setelah dipotong awal/akhir dan akan gagal.`, tab: 'tampilan' })
    return w
  }, [ready, byId, settings, presets, infos])

  const blocking = settings.logo.enabled && !settings.logo.path
  const over = isOverLimit(lic, 'videoPerBatch', ready.length)
  const targetRoot = outputDir || defaultOutputDir

  const start = () =>
    act(async () => {
      const j = await call<Job>('video:startBatch', {
        videos: ready.map((e) => ({ path: e.path, productId: e.productId && byId.has(e.productId) ? e.productId : undefined })),
        products: products.filter((p) => ready.some((e) => e.productId === p.id)),
        settings,
        outputDir
      })
      setJobId(j.id)
      return j
    }, 'Batch dimasukkan ke antrean.')

  const running = job && (job.status === 'menunggu' || job.status === 'proses')

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Video siap" value={ready.length} hint={broken.length ? `${broken.length} rusak tidak diproses` : checking.length ? `${checking.length} masih diperiksa` : 'semua terbaca'} />
        <Stat label="Platform" value={presets.length} hint={presets.map((p) => p.label.replace(/\s*\d+:\d+$/, '')).join(', ')} />
        <Stat label="Video hasil" value={ready.length * presets.length} hint="+ thumbnail & caption tiap video" />
        <Stat label="Kualitas" value={<span className="text-lg capitalize">{settings.quality}</span>} hint={`kecepatan ${settings.speed}x${settings.loudnorm ? ', volume dinormalkan' : ''}`} />
      </div>

      <Card title="Folder hasil" subtitle="Subfolder “Batch Video <tanggal jam>” dibuat otomatis, berisi satu folder per platform, checklist posting, dan laporan-batch.csv.">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Folder induk" className="min-w-[280px] flex-1">
            <Input readOnly value={targetRoot} title={targetRoot} />
          </Field>
          <Button
            icon={<FolderOpen className="h-4 w-4" />}
            onClick={() =>
              act(async () => {
                const d = await call<string[]>('dialog:openFiles', { title: 'Pilih folder hasil', directory: true, defaultPath: targetRoot })
                if (d[0]) setOutputDir(d[0])
              })
            }
          >
            Ganti folder
          </Button>
          {outputDir && (
            <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setOutputDir('')}>
              Pakai folder bawaan
            </Button>
          )}
        </div>
      </Card>

      {warnings.length > 0 && (
        <Alert tone="warning" title="Periksa sebelum render">
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
              <li key={w.text}>
                {w.text}{' '}
                {w.tab && (
                  <button type="button" className="font-semibold underline" onClick={() => goTo(w.tab!)}>
                    Perbaiki
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <LimitNotice kind="videoPerBatch" count={ready.length} />

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <Button size="lg" variant="primary" icon={<Play className="h-4 w-4" />} disabled={ready.length === 0 || over || blocking || checking.length > 0} onClick={start}>
          Proses {ready.length} video ke {presets.length} platform
        </Button>
        <div className="flex min-w-[260px] flex-1 items-start gap-2 text-xs text-slate-500">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>Semua diproses di komputer ini. Pastikan Anda punya hak pakai video dan klaim produk benar. Aplikasi tidak mengunduh video platform, tidak menghapus watermark orang lain, dan tidak mengunggah otomatis.</span>
        </div>
        {ready.length === 0 && (
          <Button variant="ghost" onClick={() => goTo('video')}>
            Tambah video
          </Button>
        )}
      </div>

      {job && (
        <div className="space-y-2">
          <JobPanel job={job} onRetry={(j) => setJobId(j.id)} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Buka folder platform:</span>
            {((job.options as { settings?: VideoSettings } | undefined)?.settings?.presets ?? settings.presets).map((id) => {
              const p = getPreset(id)
              return (
                <Button key={id} size="sm" icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={() => act(() => call('app:openPath', joinPath(job.outputDir, p.folder)))}>
                  {p.folder}
                </Button>
              )
            })}
            {running && <Badge tone="brand">Anda bisa pindah halaman; proses tetap berjalan di antrean.</Badge>}
          </div>
        </div>
      )}
    </div>
  )
}
