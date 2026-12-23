// Tab 3: preset platform, crop, hook, nama akun, logo, subtitle, kompres & pengolahan, nama file — dengan pratinjau ponsel.
import type { ReactNode } from 'react'
import { FolderOpen, ImagePlus, X } from 'lucide-react'
import { IMAGE_EXTENSIONS, PLATFORM_PRESETS, QUALITY_PRESETS, getPreset } from '@shared/constants'
import type { TextBackground, TextStyle } from '@shared/ass'
import type { CompressQuality } from '@shared/types'
import { Button, Card, Checkbox, ColorInput, Field, Input, Kbd, NumberInput, Segmented, Select, Slider, Toggle, useAction } from '@/components/ui'
import { TemplateField } from '@/components/TemplateField'
import { call } from '@/lib/api'
import type { CropMode, LogoPosition, ThumbMode } from '../../../../main/modules/video/types'
import { outputBaseName } from '../../../../main/modules/video/logic'
import { formatDateCompact } from '@shared/template'
import { HOOK_VARS, fileName, type Product, type VideoSettings } from './common'

const SPEEDS = [0.9, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.5]

function StyleControls({ style, onChange }: { style: TextStyle; onChange: (s: TextStyle) => void }) {
  const set = (p: Partial<TextStyle>) => onChange({ ...style, ...p })
  return (
    <div className="grid grid-cols-2 gap-3">
      <Slider label="Ukuran huruf" min={24} max={120} value={style.fontSize} onChange={(v) => set({ fontSize: v })} />
      <Slider label="Posisi vertikal" min={5} max={95} value={style.yPercent} onChange={(v) => set({ yPercent: v })} format={(v) => `${v}%`} />
      <ColorInput label="Warna teks" value={style.color} onChange={(v) => set({ color: v })} />
      <Field label="Latar">
        <Segmented<TextBackground>
          size="sm"
          value={style.background}
          onChange={(v) => set({ background: v })}
          options={[
            { value: 'kotak', label: 'Kotak' },
            { value: 'garis', label: 'Garis tepi' },
            { value: 'tanpa', label: 'Tanpa' }
          ]}
        />
      </Field>
      {style.background !== 'tanpa' && <ColorInput label={style.background === 'kotak' ? 'Warna kotak' : 'Warna garis'} value={style.bgColor} onChange={(v) => set({ bgColor: v })} />}
      {style.background !== 'tanpa' && <Slider label="Opasitas latar" min={0.2} max={1} step={0.05} value={style.bgOpacity} onChange={(v) => set({ bgOpacity: v })} format={(v) => `${Math.round(v * 100)}%`} />}
      <Toggle checked={style.bold} onChange={(v) => set({ bold: v })} label="Tebal" />
      <Toggle checked={!!style.uppercase} onChange={(v) => set({ uppercase: v })} label="HURUF BESAR" />
    </div>
  )
}

function Section({ title, subtitle, enabled, onToggle, children }: { title: string; subtitle?: string; enabled?: boolean; onToggle?: (v: boolean) => void; children?: ReactNode }) {
  return (
    <Card title={title} subtitle={subtitle} actions={onToggle ? <Toggle checked={!!enabled} onChange={onToggle} /> : undefined}>
      {onToggle && !enabled ? <p className="text-xs text-slate-400">Nonaktif.</p> : children}
    </Card>
  )
}

export function AppearanceTab({ settings, update, srtFound, srtTotal, sampleProduct, preview }: { settings: VideoSettings; update: (fn: (s: VideoSettings) => VideoSettings) => void; srtFound: number; srtTotal: number; sampleProduct?: Product; preview: ReactNode }) {
  const act = useAction()
  const set = <K extends keyof VideoSettings>(key: K, value: VideoSettings[K]) => update((s) => ({ ...s, [key]: value }))

  const togglePreset = (id: string, on: boolean) =>
    update((s) => {
      const next = on ? [...new Set([...s.presets, id])] : s.presets.filter((x) => x !== id)
      return { ...s, presets: next.length ? PLATFORM_PRESETS.map((p) => p.id).filter((x) => next.includes(x)) : s.presets }
    })

  const pickLogo = () =>
    act(async () => {
      const files = await call<string[]>('dialog:openFiles', { title: 'Pilih logo/watermark milik Anda', filters: [{ name: 'Gambar', extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }] })
      if (files[0]) update((s) => ({ ...s, logo: { ...s.logo, enabled: true, path: files[0] } }))
    })

  const pickSrtFolder = () =>
    act(async () => {
      const dirs = await call<string[]>('dialog:openFiles', { title: 'Pilih folder berisi file SRT', directory: true })
      if (dirs[0]) update((s) => ({ ...s, subtitle: { ...s.subtitle, srtFolder: dirs[0] } }))
    })

  const firstPreset = getPreset(settings.presets[0] ?? 'tiktok')
  const exampleName = outputBaseName(settings.renamePattern, { dateStamp: formatDateCompact(), product: sampleProduct, preset: firstPreset, index: 1, sourcePath: 'video-asli.mp4' })

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
      <div className="space-y-4">
        <Card title="Preset platform" subtitle="Satu video bisa diekspor ke beberapa preset sekaligus. Hasil tiap platform masuk folder terpisah.">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {PLATFORM_PRESETS.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:border-brand-300">
                <Checkbox checked={settings.presets.includes(p.id)} onChange={(v) => togglePreset(p.id, v)} />
                <span>
                  <span className="block text-sm font-semibold text-slate-800">{p.label}</span>
                  <span className="block text-[11px] text-slate-400">
                    {p.width}×{p.height} · folder “{p.folder}”
                  </span>
                </span>
              </label>
            ))}
          </div>
        </Card>

        <Card title="Ukuran & crop" subtitle="Cara menyesuaikan video ke rasio target.">
          <Segmented<CropMode>
            value={settings.crop.mode}
            onChange={(v) => set('crop', { ...settings.crop, mode: v })}
            options={[
              { value: 'tengah', label: 'Crop tengah' },
              { value: 'manual', label: 'Crop manual' },
              { value: 'blur', label: 'Latar blur' }
            ]}
          />
          <p className="mt-2 text-xs text-slate-500">
            {settings.crop.mode === 'tengah' && 'Video diperbesar memenuhi layar lalu dipotong di bagian tengah.'}
            {settings.crop.mode === 'manual' && 'Geser posisi potongan bila objek utama tidak di tengah.'}
            {settings.crop.mode === 'blur' && 'Video utuh di tengah, sisa layar diisi versi blur dari video yang sama.'}
          </p>
          {settings.crop.mode === 'manual' && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Slider label="Horizontal" min={0} max={100} value={settings.crop.offsetX} onChange={(v) => set('crop', { ...settings.crop, offsetX: v })} format={(v) => (v === 50 ? 'tengah' : v < 50 ? `kiri ${50 - v}` : `kanan ${v - 50}`)} />
              <Slider label="Vertikal" min={0} max={100} value={settings.crop.offsetY} onChange={(v) => set('crop', { ...settings.crop, offsetY: v })} format={(v) => (v === 50 ? 'tengah' : v < 50 ? `atas ${50 - v}` : `bawah ${v - 50}`)} />
            </div>
          )}
          {settings.crop.mode === 'blur' && (
            <div className="mt-3 max-w-xs">
              <Slider label="Kekuatan blur" min={5} max={100} value={settings.crop.blurStrength} onChange={(v) => set('crop', { ...settings.crop, blurStrength: v })} />
            </div>
          )}
        </Card>

        <Section title="Hook / teks pembuka" subtitle="Satu baris = satu hook. Hook dirotasi: video 1 memakai baris 1, video 2 baris 2, dst." enabled={settings.hook.enabled} onToggle={(v) => set('hook', { ...settings.hook, enabled: v })}>
          <div className="space-y-3">
            <TemplateField type="hook" label="Daftar hook" value={settings.hook.template} onChange={(v) => set('hook', { ...settings.hook, template: v })} variables={HOOK_VARS} rows={5} />
            <StyleControls style={settings.hook.style} onChange={(st) => set('hook', { ...settings.hook, style: st })} />
            <Field label="Lama tampil" hint="0 = sepanjang video" className="max-w-[200px]">
              <NumberInput value={settings.hook.durationSec} min={0} step={0.5} suffix="dtk" onChange={(v) => set('hook', { ...settings.hook, durationSec: Math.max(0, v) })} />
            </Field>
          </div>
        </Section>

        <Section title="Nama akun / toko" subtitle="Teks kecil, misalnya @namatoko." enabled={settings.account.enabled} onToggle={(v) => set('account', { ...settings.account, enabled: v })}>
          <div className="space-y-3">
            <Input value={settings.account.text} onChange={(e) => set('account', { ...settings.account, text: e.target.value })} placeholder="@namatoko" />
            <StyleControls style={settings.account.style} onChange={(st) => set('account', { ...settings.account, style: st })} />
          </div>
        </Section>

        <Section title="Logo / watermark milik Anda" subtitle="Gunakan logo Anda sendiri. Aplikasi tidak menghapus watermark orang lain." enabled={settings.logo.enabled} onToggle={(v) => set('logo', { ...settings.logo, enabled: v })}>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Input readOnly value={settings.logo.path ? fileName(settings.logo.path) : ''} placeholder="Belum ada file logo (PNG transparan disarankan)" title={settings.logo.path} />
              <Button icon={<ImagePlus className="h-4 w-4" />} onClick={pickLogo}>
                Pilih
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Posisi">
                <Select value={settings.logo.position} onChange={(e) => set('logo', { ...settings.logo, position: e.target.value as LogoPosition })}>
                  <option value="kiri-atas">Kiri atas</option>
                  <option value="tengah-atas">Tengah atas</option>
                  <option value="kanan-atas">Kanan atas</option>
                  <option value="kiri-bawah">Kiri bawah</option>
                  <option value="tengah-bawah">Tengah bawah</option>
                  <option value="kanan-bawah">Kanan bawah</option>
                </Select>
              </Field>
              <Slider label="Ukuran" min={5} max={50} value={settings.logo.sizePercent} onChange={(v) => set('logo', { ...settings.logo, sizePercent: v })} format={(v) => `${v}%`} />
              <Slider label="Opasitas" min={0.1} max={1} step={0.05} value={settings.logo.opacity} onChange={(v) => set('logo', { ...settings.logo, opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
            </div>
          </div>
        </Section>

        <Section title="Subtitle dari file SRT" subtitle="SRT harus bernama sama dengan video, misal video1.mp4 + video1.srt." enabled={settings.subtitle.enabled} onToggle={(v) => set('subtitle', { ...settings.subtitle, enabled: v })}>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Input readOnly value={settings.subtitle.srtFolder || 'Di samping file video'} title={settings.subtitle.srtFolder} />
              <Button icon={<FolderOpen className="h-4 w-4" />} onClick={pickSrtFolder}>
                Folder SRT
              </Button>
              {settings.subtitle.srtFolder && <Button variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => set('subtitle', { ...settings.subtitle, srtFolder: '' })} title="Cari di samping video" />}
            </div>
            <p className={srtFound < srtTotal ? 'text-xs text-amber-700' : 'text-xs text-emerald-700'}>
              SRT ditemukan untuk {srtFound} dari {srtTotal} video terpilih{srtFound < srtTotal ? '. Video tanpa SRT tetap diproses tanpa subtitle.' : '.'}
            </p>
            <StyleControls style={settings.subtitle.style} onChange={(st) => set('subtitle', { ...settings.subtitle, style: st })} />
          </div>
        </Section>

        <Card title="Pengolahan video">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Kualitas kompres">
              <Segmented<CompressQuality> value={settings.quality} onChange={(v) => set('quality', v)} options={(Object.keys(QUALITY_PRESETS) as CompressQuality[]).map((k) => ({ value: k, label: QUALITY_PRESETS[k].label }))} />
            </Field>
            <Field label="Kecepatan">
              <Select value={String(settings.speed)} onChange={(e) => set('speed', Number(e.target.value))}>
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s.toLocaleString('id-ID', { minimumFractionDigits: 1 })}x{s === 1 ? ' (normal)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Potong awal" hint="Detik yang dibuang di awal tiap video">
              <NumberInput value={settings.trimStart} min={0} step={0.5} suffix="dtk" onChange={(v) => set('trimStart', Math.max(0, v))} />
            </Field>
            <Field label="Potong akhir" hint="Detik yang dibuang di akhir tiap video">
              <NumberInput value={settings.trimEnd} min={0} step={0.5} suffix="dtk" onChange={(v) => set('trimEnd', Math.max(0, v))} />
            </Field>
            <Field label="Thumbnail (.jpg)">
              <Segmented<ThumbMode>
                size="sm"
                value={settings.thumbnail.mode}
                onChange={(v) => set('thumbnail', { ...settings.thumbnail, mode: v })}
                options={[
                  { value: 'awal', label: 'Awal' },
                  { value: 'tengah', label: 'Tengah' },
                  { value: 'akhir', label: 'Akhir' },
                  { value: 'detik', label: 'Detik' },
                  { value: 'tanpa', label: 'Tanpa' }
                ]}
              />
              {settings.thumbnail.mode === 'detik' && (
                <div className="mt-2 max-w-[160px]">
                  <NumberInput value={settings.thumbnail.second} min={0} step={0.5} suffix="dtk" onChange={(v) => set('thumbnail', { ...settings.thumbnail, second: Math.max(0, v) })} />
                </div>
              )}
            </Field>
            <div className="space-y-3 pt-5">
              <Toggle checked={settings.loudnorm} onChange={(v) => set('loudnorm', v)} label="Normalisasi volume audio" hint="Volume antar video dibuat seragam (EBU R128)." />
              <Toggle checked={settings.checklist} onChange={(v) => set('checklist', v)} label="Buat checklist posting per platform" />
            </div>
          </div>
          <div className="mt-4">
            <Field label="Pola nama file" hint={<span>Contoh hasil: <b>{exampleName}.mp4</b></span>}>
              <Input value={settings.renamePattern} onChange={(e) => set('renamePattern', e.target.value)} />
            </Field>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {['{tanggal}', '{produk}', '{platform}', '{nomor}', '{nama_asli}', '{sku}'].map((t) => (
                <button key={t} type="button" onClick={() => set('renamePattern', `${settings.renamePattern}${settings.renamePattern && !/[_\-\s]$/.test(settings.renamePattern) ? '_' : ''}${t}`)}>
                  <Kbd>{t}</Kbd>
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
      <div className="lg:sticky lg:top-4">
        <Card title="Pratinjau ponsel">{preview}</Card>
      </div>
    </div>
  )
}
