// Gaya subtitle & ekspor: 9:16, crop tengah/latar blur, judul, logo, subtitle kata-per-kata/kalimat, caption & hashtag, batch ekspor.
import { useState } from 'react'
import { Eye, FolderOpen, Image as ImageIcon, Rocket, X } from 'lucide-react'
import type { Job } from '@shared/types'
import { PLATFORM_PRESETS, QUALITY_PRESETS } from '@shared/constants'
import type { TextBackground, TextStyle } from '@shared/ass'
import { basename, call, mediaUrl, useJob } from '@/lib/api'
import { Alert, Button, Card, ColorInput, Field, Input, Segmented, Select, Slider, Toggle, useAction } from '@/components/ui'
import { TemplateField } from '@/components/TemplateField'
import { LimitNotice } from '@/components/LimitNotice'
import { JobPanel } from '@/components/JobPanel'
import { DEFAULT_CLIP_EXPORT, type ClipExportOptions, type ClipperProject, type LogoPosition } from '../../../../main/modules/clipper/shared'

function StyleEditor({ value, onChange, highlight }: { value: TextStyle; onChange: (s: TextStyle) => void; highlight?: boolean }) {
  const set = (patch: Partial<TextStyle>) => onChange({ ...value, ...patch })
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Slider label="Ukuran huruf" value={value.fontSize} min={28} max={110} onChange={(v) => set({ fontSize: v })} />
      <Slider label="Posisi vertikal" value={value.yPercent} min={8} max={92} onChange={(v) => set({ yPercent: v })} format={(v) => `${v}%`} />
      <ColorInput label="Warna teks" value={value.color} onChange={(v) => set({ color: v })} />
      {highlight && <ColorInput label="Warna kata aktif" value={value.highlightColor ?? '#FACC15'} onChange={(v) => set({ highlightColor: v })} />}
      <Field label="Latar teks">
        <Select value={value.background} onChange={(e) => set({ background: e.target.value as TextBackground })}>
          <option value="garis">Garis tepi (outline)</option>
          <option value="kotak">Kotak</option>
          <option value="tanpa">Tanpa latar</option>
        </Select>
      </Field>
      {value.background !== 'tanpa' && <ColorInput label="Warna latar/garis" value={value.bgColor} onChange={(v) => set({ bgColor: v })} />}
      {value.background !== 'tanpa' && <Slider label="Kepekatan latar" value={Math.round(value.bgOpacity * 100)} min={10} max={100} onChange={(v) => set({ bgOpacity: v / 100 })} format={(v) => `${v}%`} />}
      <div className="flex flex-col gap-2 pt-1">
        <Toggle checked={value.bold} onChange={(v) => set({ bold: v })} label="Tebal" />
        <Toggle checked={!!value.uppercase} onChange={(v) => set({ uppercase: v })} label="HURUF BESAR" />
      </div>
    </div>
  )
}

export function ExportPanel({ project, options, setOptions, selected, onJob, jobId, beforeExport }: { project: ClipperProject; options: ClipExportOptions; setOptions: (o: ClipExportOptions) => void; selected: string[]; onJob: (j: Job) => void; jobId: string | null; beforeExport: () => Promise<void> }) {
  const act = useAction()
  const job = useJob(jobId)
  const [preview, setPreview] = useState<string | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const set = (patch: Partial<ClipExportOptions>) => setOptions({ ...options, ...patch })
  const selClips = project.clips.filter((c) => selected.includes(c.id))
  const previewClip = selClips[0] ?? project.clips[0]
  const hasTranscript = !!project.transcript?.segments.length

  const pickLogo = async () => {
    const files = await call<string[]>('dialog:openFiles', { title: 'Pilih logo', filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
    if (files[0]) set({ logoPath: files[0] })
  }

  const doPreview = async () => {
    if (!previewClip) return
    setPreviewBusy(true)
    await beforeExport()
    const at = Math.min(2, Math.max(0.3, (previewClip.end - previewClip.start) / 3))
    const p = await act(() => call<string>('clipper:preview', project.id, previewClip, options, at))
    setPreviewBusy(false)
    if (p) setPreview(p)
  }

  const doExport = async () => {
    if (!selClips.length) return
    setExporting(true)
    await beforeExport()
    const j = await act(() => call<Job>('clipper:exportClips', project.id, selClips.map((c) => c.id), options), `Ekspor ${selClips.length} klip dimulai.`)
    setExporting(false)
    if (j) onJob(j)
  }

  const openFolder = async () => {
    const dir = await act(() => call<string>('clipper:outputDir', project.id))
    if (dir) await act(() => call('app:openPath', dir))
  }

  const pendingExported = new Set([...(project.exportedClipIds ?? []), ...project.clips.filter((c) => c.status === 'diekspor').map((c) => c.id), ...selClips.map((c) => c.id)])

  return (
    <div className="space-y-4">
      <Card title="Format video" subtitle={`9:16 (1080×1920) untuk ${PLATFORM_PRESETS.filter((p) => p.ratio === '9:16' && p.id !== 'shopee').map((p) => p.label.replace(' 9:16', '')).join(', ')}.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Isi bingkai 9:16">
            <Segmented value={options.layout} onChange={(v) => set({ layout: v })} options={[{ value: 'blur', label: 'Latar blur' }, { value: 'tengah', label: 'Crop tengah' }]} />
          </Field>
          <Field label="Kualitas">
            <Select value={options.quality} onChange={(e) => set({ quality: e.target.value as ClipExportOptions['quality'] })}>
              {Object.entries(QUALITY_PRESETS).map(([k, q]) => (
                <option key={k} value={k}>
                  {q.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-500">Crop tengah memotong sisi kiri-kanan video landscape. Latar blur menampilkan seluruh gambar dengan latar buram. Pelacakan wajah otomatis belum tersedia.</p>
      </Card>

      <Card title="Subtitle" actions={<Toggle checked={options.burnSubtitle} onChange={(v) => set({ burnSubtitle: v })} label="Tempel ke video" />}>
        {!hasTranscript && <Alert tone="warning" className="mb-3">Proyek belum punya transkrip, jadi subtitle akan kosong.</Alert>}
        {options.burnSubtitle ? (
          <div className="space-y-3">
            <Segmented value={options.subtitleMode} onChange={(v) => set({ subtitleMode: v })} options={[{ value: 'kata', label: 'Kata per kata (sorot kata aktif)' }, { value: 'kalimat', label: 'Kalimat biasa' }]} />
            <StyleEditor value={options.subStyle} onChange={(s) => set({ subStyle: s })} highlight={options.subtitleMode === 'kata'} />
            <p className="text-[11px] text-slate-400">Font: Inter (bawaan aplikasi).</p>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Subtitle tidak ditempel. Anda tetap bisa menyimpan file SRT terpisah.</p>
        )}
        <div className="mt-3">
          <Toggle checked={options.exportSrt} onChange={(v) => set({ exportSrt: v })} label="Simpan juga file SRT terpisah per klip" />
        </div>
      </Card>

      <Card title="Judul / hook di video" actions={<Toggle checked={options.showTitle} onChange={(v) => set({ showTitle: v })} label="Tampilkan" />}>
        {options.showTitle ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">Teks diambil dari judul tiap klip (tab Klip).</p>
            <StyleEditor value={options.titleStyle} onChange={(s) => set({ titleStyle: s })} />
            <Slider label="Lama tampil" value={options.titleSeconds} min={0} max={15} onChange={(v) => set({ titleSeconds: v })} format={(v) => (v === 0 ? 'sepanjang klip' : `${v} detik`)} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Judul tidak ditampilkan di video.</p>
        )}
      </Card>

      <Card title="Logo Anda">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="File logo (PNG transparan disarankan)" className="min-w-[220px] flex-1">
            <div className="flex gap-2">
              <Input readOnly value={options.logoPath ? basename(options.logoPath) : ''} placeholder="Tanpa logo" />
              <Button icon={<ImageIcon className="h-4 w-4" />} onClick={pickLogo}>
                Pilih
              </Button>
              {options.logoPath && (
                <Button variant="ghost" onClick={() => set({ logoPath: '' })} title="Hapus logo">
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </Field>
          {options.logoPath && (
            <>
              <Field label="Posisi">
                <Select value={options.logoPosition} onChange={(e) => set({ logoPosition: e.target.value as LogoPosition })}>
                  <option value="kanan-atas">Kanan atas</option>
                  <option value="kiri-atas">Kiri atas</option>
                  <option value="kanan-bawah">Kanan bawah</option>
                  <option value="kiri-bawah">Kiri bawah</option>
                </Select>
              </Field>
              <div className="w-44">
                <Slider label="Lebar" value={options.logoSizePct} min={6} max={35} onChange={(v) => set({ logoSizePct: v })} format={(v) => `${v}%`} />
              </div>
            </>
          )}
        </div>
      </Card>

      <Card title="Caption & hashtag" actions={<Toggle checked={options.captionFile} onChange={(v) => set({ captionFile: v })} label="Buat file .txt per klip" />}>
        {options.captionFile && (
          <div className="space-y-3">
            <TemplateField type="caption" label="Template caption" value={options.captionTemplate} onChange={(v) => set({ captionTemplate: v })} variables={['judul_klip', 'akun', 'tanggal', 'platform']} rows={3} />
            <TemplateField type="hashtag" label="Hashtag" value={options.hashtagTemplate} onChange={(v) => set({ hashtagTemplate: v })} variables={[]} rows={2} />
            <Field label="Nama akun ({akun})">
              <Input value={options.account} onChange={(e) => set({ account: e.target.value })} placeholder="@akunanda" />
            </Field>
          </div>
        )}
        <div className="mt-3">
          <Toggle checked={options.thumbnail} onChange={(v) => set({ thumbnail: v })} label="Buat thumbnail JPG per klip" />
        </div>
      </Card>

      <Card
        title="Pratinjau & ekspor"
        actions={
          <Button size="sm" variant="ghost" onClick={() => setOptions({ ...DEFAULT_CLIP_EXPORT })}>
            Kembalikan gaya bawaan
          </Button>
        }
      >
        <div className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
          <div>
            <div className="flex aspect-[9/16] w-full items-center justify-center overflow-hidden rounded-lg bg-slate-900 text-center text-xs text-slate-400">
              {preview ? <img src={mediaUrl(preview)} className="h-full w-full object-contain" alt="Pratinjau klip" /> : <span className="px-3">Pratinjau frame 9:16</span>}
            </div>
            <Button size="sm" className="mt-2 w-full" icon={<Eye className="h-3.5 w-3.5" />} loading={previewBusy} disabled={!previewClip} onClick={doPreview}>
              Pratinjau frame
            </Button>
            {previewClip && <p className="mt-1 truncate text-[11px] text-slate-400">Dari: {previewClip.title || 'klip pertama'}</p>}
          </div>
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              {selClips.length ? `${selClips.length} klip dipilih untuk diekspor.` : 'Pilih klip di tab Klip (centang) untuk diekspor.'} Hasil disimpan ke folder hasil / AI Clipper / {project.name}.
            </p>
            <LimitNotice kind="clipsPerVideo" count={pendingExported.size} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="lg" icon={<Rocket className="h-4 w-4" />} disabled={!selClips.length} loading={exporting} onClick={doExport}>
                Ekspor {selClips.length || ''} klip
              </Button>
              <Button size="lg" icon={<FolderOpen className="h-4 w-4" />} onClick={openFolder}>
                Buka folder hasil
              </Button>
            </div>
            {job && <JobPanel job={job} onRetry={onJob} title="Ekspor klip" compact />}
          </div>
        </div>
      </Card>
    </div>
  )
}
