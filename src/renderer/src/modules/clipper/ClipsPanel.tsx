// Daftar & editor klip: buat manual, saran potong dari jeda, buang jeda, judul dari template, duplikat untuk variasi hook.
import { useEffect, useMemo, useState } from 'react'
import { AudioLines, CheckCircle2, Copy, FileDown, Loader2, Magnet, Play, Plus, Trash2, Wand2, XCircle } from 'lucide-react'
import { formatClock } from '@shared/subtitle'
import { call } from '@/lib/api'
import { Alert, Badge, Button, Card, Checkbox, Field, Input, NumberInput, ProgressBar, Toggle, cx, useAction } from '@/components/ui'
import { TemplateField } from '@/components/TemplateField'
import { autoTitle, clipDuration, clipWarnings, computeKeepRanges, formatTimeInput, keepDuration, newId, parseTimeInput, snapToPause, titleFromTemplate, type Clip, type ClipperProject } from '../../../../main/modules/clipper/shared'
import { fmtSec, useClipperProgress } from './hooks'

export function clipStatusBadge(c: Clip) {
  switch (c.status) {
    case 'diekspor':
      return (
        <Badge tone="green">
          <CheckCircle2 className="h-3 w-3" />
          Diekspor
        </Badge>
      )
    case 'proses':
      return (
        <Badge tone="brand">
          <Loader2 className="h-3 w-3 animate-spin" />
          Proses
        </Badge>
      )
    case 'gagal':
      return (
        <Badge tone="red">
          <XCircle className="h-3 w-3" />
          Gagal
        </Badge>
      )
    default:
      return <Badge>Draf</Badge>
  }
}

function TimeField({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState(formatTimeInput(value))
  useEffect(() => setText(formatTimeInput(value)), [value])
  const commit = () => {
    const v = parseTimeInput(text)
    if (v === null) setText(formatTimeInput(value))
    else if (Math.abs(v - value) > 0.001) onChange(v)
  }
  return (
    <Field label={label}>
      <Input className="h-8 py-1 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} placeholder="m:ss" />
    </Field>
  )
}

export function ClipsPanel({
  project,
  update,
  currentTime,
  onPlayClip,
  selected,
  setSelected
}: {
  project: ClipperProject
  update: (fn: (p: ClipperProject) => ClipperProject) => void
  currentTime: number
  onPlayClip: (c: Clip) => void
  selected: string[]
  setSelected: (ids: string[]) => void
}) {
  const act = useAction()
  const [newStart, setNewStart] = useState(0)
  const [newEnd, setNewEnd] = useState(30)
  const [silenceBusy, setSilenceBusy] = useState<number | null>(null)
  const [noiseDb, setNoiseDb] = useState(project.silences?.noiseDb ?? -32)
  const [minDur, setMinDur] = useState(project.silences?.minDuration ?? 0.5)
  const segments = useMemo(() => project.transcript?.segments ?? [], [project.transcript])
  const silences = project.silences?.ranges ?? []
  const duration = project.probe.duration

  useClipperProgress((p) => {
    if (p.type === 'silence' && p.projectId === project.id) setSilenceBusy(p.done ? null : p.progress)
  })

  const setClip = (id: string, patch: Partial<Clip>) =>
    update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch, status: patch.status ?? (c.status === 'proses' ? c.status : 'draft') } : c)) }))

  const addClip = (start: number, end: number) => {
    const s = Math.max(0, Math.min(start, end))
    const e = Math.min(duration, Math.max(start, end))
    const clip: Clip = { id: newId(), title: autoTitle(segments, { start: s, end: e }), start: s, end: e, removeSilence: false, status: 'draft', createdAt: Date.now() }
    update((p) => ({ ...p, clips: [...p.clips, clip] }))
    setSelected([...selected, clip.id])
  }

  const duplicate = (c: Clip) => {
    const variant = (c.variant ?? 1) + 1
    const nextTitle = project.titleTemplate ? titleFromTemplate(project.titleTemplate, project.clips.length, { judul_klip: c.title }) : c.title
    const copy: Clip = { ...c, id: newId(), title: nextTitle === c.title ? `${c.title} (variasi ${variant})` : nextTitle, status: 'draft', outputs: undefined, error: undefined, exportedAt: undefined, createdAt: Date.now(), variant }
    update((p) => {
      const idx = p.clips.findIndex((x) => x.id === c.id)
      const clips = [...p.clips]
      clips.splice(idx + 1, 0, copy)
      return { ...p, clips }
    })
  }

  const remove = (c: Clip) => {
    if (!window.confirm(`Hapus klip "${c.title || 'tanpa judul'}"? File hasil ekspor tidak ikut terhapus.`)) return
    update((p) => ({ ...p, clips: p.clips.filter((x) => x.id !== c.id) }))
    setSelected(selected.filter((id) => id !== c.id))
  }

  const snap = (c: Clip) => {
    if (!silences.length) {
      void act(async () => {
        throw new Error('Deteksi jeda dulu untuk memakai saran titik potong.')
      })
      return
    }
    const s = snapToPause(c.start, silences, 4)
    const e = snapToPause(c.end, silences, 4)
    if (s === null && e === null) {
      void act(async () => {
        throw new Error('Tidak ada jeda dalam 4 detik dari awal/akhir klip ini.')
      })
      return
    }
    setClip(c.id, { start: s ?? c.start, end: e ?? c.end })
  }

  const detect = async () => {
    setSilenceBusy(0)
    const p = await act(() => call<ClipperProject>('clipper:detectSilence', project.id, { noiseDb, minDuration: minDur }), undefined)
    setSilenceBusy(null)
    if (p?.silences) update((cur) => ({ ...cur, silences: p.silences }))
  }

  const applyTemplate = (ids: string[]) => {
    const tpl = project.titleTemplate ?? ''
    if (!tpl.trim()) return
    update((p) => ({
      ...p,
      clips: p.clips.map((c, i) => (ids.includes(c.id) ? { ...c, title: titleFromTemplate(tpl, i, { judul_klip: autoTitle(segments, c) || c.title }), status: c.status === 'proses' ? c.status : 'draft' } : c))
    }))
  }

  const saveClipSrt = async (c: Clip) => {
    const target = await call<string | null>('dialog:saveFile', { title: 'Simpan SRT klip', defaultPath: `${c.title || 'klip'}.srt`, filters: [{ name: 'SRT', extensions: ['srt'] }] })
    if (!target) return
    await act(() => call('clipper:exportClipSrt', project.id, c, target, project.exportOptions), 'SRT klip disimpan.')
  }

  const allSelected = project.clips.length > 0 && project.clips.every((c) => selected.includes(c.id))
  const manualWarnings = clipWarnings({ start: newStart, end: newEnd }, duration)

  return (
    <div className="space-y-4">
      <Card title="Buat klip manual" subtitle="Atau tandai kalimat awal & akhir di tab Transkrip.">
        <div className="grid grid-cols-[1fr_auto_1fr_auto_auto] items-end gap-2">
          <TimeField label="Mulai" value={newStart} onChange={setNewStart} />
          <Button size="sm" variant="ghost" title="Pakai posisi video sekarang" onClick={() => setNewStart(currentTime)}>
            ⟵ video
          </Button>
          <TimeField label="Selesai" value={newEnd} onChange={setNewEnd} />
          <Button size="sm" variant="ghost" title="Pakai posisi video sekarang" onClick={() => setNewEnd(currentTime)}>
            ⟵ video
          </Button>
          <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} disabled={newEnd - newStart <= 0.2} onClick={() => addClip(newStart, newEnd)}>
            Tambah
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Durasi {fmtSec(Math.max(0, newEnd - newStart))}. Format waktu: menit:detik, misalnya 12:30.</p>
        {manualWarnings.map((w, i) => (
          <p key={i} className={cx('mt-1 text-xs', w.tone === 'error' ? 'text-rose-700' : w.tone === 'warning' ? 'text-amber-700' : 'text-slate-500')}>
            {w.message}
          </p>
        ))}
      </Card>

      <Card title="Jeda (silence)" subtitle="Dipakai untuk saran titik potong dan membuang jeda kosong di dalam klip.">
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
          <Field label="Ambang senyap" hint="Lebih kecil = lebih ketat">
            <NumberInput value={noiseDb} onChange={setNoiseDb} step={1} min={-80} max={-10} suffix="dB" />
          </Field>
          <Field label="Jeda minimal">
            <NumberInput value={minDur} onChange={setMinDur} step={0.1} min={0.2} max={5} suffix="dtk" />
          </Field>
          <Button icon={<AudioLines className="h-4 w-4" />} loading={silenceBusy !== null} onClick={detect}>
            {silences.length ? 'Deteksi ulang' : 'Deteksi jeda'}
          </Button>
        </div>
        {silenceBusy !== null && <ProgressBar className="mt-3" value={silenceBusy} />}
        {project.silences && silenceBusy === null && <p className="mt-2 text-xs text-slate-500">{silences.length} jeda ditemukan dan disimpan di proyek.</p>}
      </Card>

      <Card title="Judul klip dari template">
        <TemplateField
          type="judul_klip"
          label="Template judul (satu baris = satu variasi, dirotasi per klip)"
          value={project.titleTemplate ?? '{judul_klip}'}
          onChange={(v) => update((p) => ({ ...p, titleTemplate: v }))}
          variables={['judul_klip', 'akun', 'tanggal']}
          rows={3}
          hint="{judul_klip} diisi kalimat pertama klip."
        />
        <div className="mt-2 flex gap-2">
          <Button size="sm" icon={<Wand2 className="h-3.5 w-3.5" />} disabled={!selected.length} onClick={() => applyTemplate(selected)}>
            Terapkan ke klip terpilih ({selected.length})
          </Button>
        </div>
      </Card>

      <Card
        title={`Daftar klip (${project.clips.length})`}
        actions={project.clips.length > 0 && <Checkbox checked={allSelected} onChange={(v) => setSelected(v ? project.clips.map((c) => c.id) : [])} label={<span className="text-xs">Pilih semua</span>} />}
      >
        {!project.clips.length ? (
          <Alert tone="info">Belum ada klip. Buat dari transkrip atau masukkan waktu secara manual.</Alert>
        ) : (
          <div className="space-y-3">
            {project.clips.map((c, i) => {
              const warns = clipWarnings(c, duration)
              const keep = c.removeSilence && silences.length ? computeKeepRanges(c, silences, { minGap: project.exportOptions?.silenceMinGap, pad: project.exportOptions?.silencePad }) : null
              return (
                <div key={c.id} className={cx('rounded-lg border p-3', selected.includes(c.id) ? 'border-brand-300 bg-brand-50/30' : 'border-slate-200')}>
                  <div className="flex items-center gap-2">
                    <Checkbox checked={selected.includes(c.id)} onChange={(v) => setSelected(v ? [...selected, c.id] : selected.filter((x) => x !== c.id))} />
                    <span className="w-6 text-xs font-semibold text-slate-400">{i + 1}.</span>
                    <Input className="h-8 flex-1 py-1 text-sm font-semibold" value={c.title} placeholder="Judul klip" onChange={(e) => setClip(c.id, { title: e.target.value })} />
                    {clipStatusBadge(c)}
                  </div>
                  <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2 pl-14">
                    <TimeField label="Mulai" value={c.start} onChange={(v) => setClip(c.id, { start: v })} />
                    <TimeField label="Selesai" value={c.end} onChange={(v) => setClip(c.id, { end: v })} />
                    <div className="pb-1.5 text-xs text-slate-600">
                      {fmtSec(clipDuration(c))}
                      {keep && <span className="block text-[11px] text-emerald-700">→ {fmtSec(keepDuration(keep))} tanpa jeda</span>}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-14">
                    <Button size="sm" icon={<Play className="h-3.5 w-3.5" />} onClick={() => onPlayClip(c)}>
                      Putar
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Magnet className="h-3.5 w-3.5" />} onClick={() => snap(c)} title="Geser awal & akhir ke jeda terdekat">
                      Jepret ke jeda
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => duplicate(c)} title="Duplikat untuk variasi hook/judul">
                      Duplikat
                    </Button>
                    <Button size="sm" variant="ghost" icon={<FileDown className="h-3.5 w-3.5" />} onClick={() => saveClipSrt(c)} disabled={!segments.length}>
                      SRT
                    </Button>
                    <div className="ml-1">
                      <Toggle checked={c.removeSilence} onChange={(v) => setClip(c.id, { removeSilence: v })} label={<span className="text-xs">Buang jeda kosong</span>} />
                    </div>
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => remove(c)} title="Hapus klip">
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>
                  {warns.map((w, k) => (
                    <p key={k} className={cx('mt-1.5 pl-14 text-xs', w.tone === 'error' ? 'text-rose-700' : w.tone === 'warning' ? 'text-amber-700' : 'text-slate-500')}>
                      {w.message}
                    </p>
                  ))}
                  {c.status === 'gagal' && c.error && <p className="mt-1.5 pl-14 text-xs text-rose-700">Gagal: {c.error}</p>}
                  {c.status === 'diekspor' && c.outputs?.[0] && (
                    <button type="button" className="mt-1.5 pl-14 text-xs font-semibold text-brand-700 hover:underline" onClick={() => call('app:showItem', c.outputs![0]).catch(() => undefined)}>
                      Tampilkan file hasil
                    </button>
                  )}
                  <p className="mt-1 pl-14 font-mono text-[11px] text-slate-400">
                    {formatClock(c.start)} – {formatClock(c.end)}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
