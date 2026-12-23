// Ruang kerja satu proyek: pemutar video + daftar klip (kiri), tab Transkrip / Klip / Gaya & ekspor (kanan).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, Check, Clapperboard, Loader2, Pause, Play } from 'lucide-react'
import type { Job } from '@shared/types'
import { formatClock, type Segment } from '@shared/subtitle'
import { call, formatDuration, mediaUrl } from '@/lib/api'
import { Alert, Badge, Button, Card, Input, Spinner, Tabs, cx, useAction } from '@/components/ui'
import { VIDEO_EXTENSIONS } from '@shared/constants'
import { DEFAULT_CLIP_EXPORT, autoTitle, clipDuration, newId, type Clip, type ClipExportOptions, type ClipperProject } from '../../../../main/modules/clipper/shared'
import { TranscribePanel } from './TranscribePanel'
import { TranscriptEditor } from './TranscriptEditor'
import { ClipsPanel, clipStatusBadge } from './ClipsPanel'
import { ExportPanel } from './ExportPanel'
import { useClipperProgress, useDebouncedEffect } from './hooks'

type Tab = 'transkrip' | 'klip' | 'ekspor'

export function Workspace({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const act = useAction()
  const [project, setProject] = useState<ClipperProject | null>(null)
  const [loadError, setLoadError] = useState<string>()
  const [tab, setTab] = useState<Tab>('transkrip')
  const [selected, setSelected] = useState<string[]>([])
  const [saveState, setSaveState] = useState<'tersimpan' | 'menyimpan' | 'belum'>('tersimpan')
  const [jobId, setJobId] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const stopAt = useRef<number | null>(null)
  const dirty = useRef(false)
  const latest = useRef<ClipperProject | null>(null)
  latest.current = project

  const load = useCallback(async () => {
    try {
      const p = await call<ClipperProject>('clipper:loadProject', projectId)
      setProject(p)
      setLoadError(undefined)
      setTab(p.transcript?.segments.length ? (p.clips.length ? 'klip' : 'transkrip') : 'transkrip')
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e))
    }
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  const update = useCallback((fn: (p: ClipperProject) => ClipperProject) => {
    setProject((p) => (p ? fn(p) : p))
    dirty.current = true
    setSaveState('belum')
  }, [])

  const inflight = useRef<Promise<void> | null>(null)
  const saveNow = useCallback(async () => {
    if (inflight.current) await inflight.current
    const p = latest.current
    if (!p || !dirty.current) return
    dirty.current = false
    setSaveState('menyimpan')
    const run = call('clipper:saveProject', p).then(
      () => setSaveState(dirty.current ? 'belum' : 'tersimpan'),
      () => {
        dirty.current = true
        setSaveState('belum')
      }
    )
    inflight.current = run.finally(() => {
      inflight.current = null
    })
    await inflight.current
  }, [])

  useDebouncedEffect(() => void saveNow(), [project], 900)

  // Simpan saat keluar dari proyek.
  useEffect(() => () => void saveNow(), [saveNow])

  useClipperProgress((e) => {
    if (e.type === 'clipStatus' && e.projectId === projectId) {
      setProject((p) =>
        p
          ? { ...p, clips: p.clips.map((c) => (c.id === e.clipId ? { ...c, status: e.status, outputs: e.outputs ?? c.outputs, error: e.error, exportedAt: e.status === 'proses' ? c.exportedAt : Date.now() } : c)) }
          : p
      )
    }
    if (e.type === 'transcribe' && e.projectId === projectId && e.done && !e.error) {
      // Transkrip disimpan oleh main process; muat ulang bagian transkrip.
      call<ClipperProject>('clipper:loadProject', projectId)
        .then((p) => setProject((cur) => (cur ? { ...cur, transcript: p.transcript } : p)))
        .catch(() => undefined)
    }
  })

  const seek = useCallback((t: number) => {
    const v = videoRef.current
    if (!v) return
    stopAt.current = null
    v.currentTime = Math.max(0, t)
    setCurrentTime(t)
  }, [])

  const playClip = useCallback((c: Clip) => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = c.start
    stopAt.current = c.end
    void v.play()
  }, [])

  const createClip = useCallback(
    (start: number, end: number) => {
      const segs = latest.current?.transcript?.segments ?? []
      const clip: Clip = { id: newId(), title: autoTitle(segs, { start, end }), start, end, removeSilence: false, status: 'draft', createdAt: Date.now() }
      update((p) => ({ ...p, clips: [...p.clips, clip] }))
      setSelected((s) => [...s, clip.id])
      setTab('klip')
    },
    [update]
  )

  const setSegments = useCallback((segments: Segment[]) => update((p) => (p.transcript ? { ...p, transcript: { ...p.transcript, segments } } : p)), [update])
  const options: ClipExportOptions = useMemo(() => project?.exportOptions ?? DEFAULT_CLIP_EXPORT, [project?.exportOptions])
  const setOptions = useCallback((o: ClipExportOptions) => update((p) => ({ ...p, exportOptions: o })), [update])

  const relink = async () => {
    const files = await call<string[]>('dialog:openFiles', { title: 'Cari video sumber', filters: [{ name: 'Video', extensions: VIDEO_EXTENSIONS.map((e) => e.slice(1)) }] })
    if (!files[0]) return
    const p = await act(() => call<ClipperProject>('clipper:relinkSource', projectId, files[0]), 'Video sumber ditemukan.')
    if (p) {
      setProject(p)
      setVideoError(false)
    }
  }

  if (loadError)
    return (
      <div className="space-y-3">
        <Button icon={<ArrowLeft className="h-4 w-4" />} onClick={onClose}>
          Kembali ke daftar proyek
        </Button>
        <Alert tone="error">{loadError}</Alert>
      </div>
    )
  if (!project)
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    )

  const segments = project.transcript?.segments ?? []
  const tabs: { value: Tab; label: string; badge?: ReactNode }[] = [
    { value: 'transkrip', label: 'Transkrip', badge: segments.length ? <Badge>{segments.length}</Badge> : undefined },
    { value: 'klip', label: 'Klip', badge: project.clips.length ? <Badge>{project.clips.length}</Badge> : undefined },
    { value: 'ekspor', label: 'Gaya subtitle & ekspor', badge: selected.length ? <Badge tone="brand">{selected.length}</Badge> : undefined }
  ]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} onClick={async () => {
          await saveNow()
          onClose()
        }}>
          Proyek
        </Button>
        <Input className="h-9 max-w-md flex-1 font-semibold" value={project.name} onChange={(e) => update((p) => ({ ...p, name: e.target.value }))} />
        <span className="text-xs text-slate-500">
          {formatDuration(project.probe.duration)} · {project.probe.width}×{project.probe.height}
        </span>
        <span className="ml-auto flex items-center gap-1 text-xs text-slate-400">
          {saveState === 'menyimpan' ? <Loader2 className="h-3 w-3 animate-spin" /> : saveState === 'tersimpan' ? <Check className="h-3 w-3" /> : null}
          {saveState === 'tersimpan' ? 'Tersimpan' : saveState === 'menyimpan' ? 'Menyimpan…' : 'Perubahan belum disimpan'}
        </span>
      </div>

      <div className="grid gap-5 xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="space-y-4 xl:sticky xl:top-0 xl:self-start">
          <Card className="overflow-hidden">
            <div className="-m-5">
              {videoError ? (
                <div className="flex aspect-video flex-col items-center justify-center gap-2 bg-slate-900 p-4 text-center text-sm text-slate-300">
                  <AlertTriangle className="h-6 w-6 text-amber-400" />
                  Video sumber tidak bisa diputar di pratinjau (format/codec belum didukung pemutar) atau file sudah dipindah.
                  <span className="text-xs text-slate-400">Transkripsi dan ekspor tetap bisa berjalan selama file masih ada.</span>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setVideoError(false)}>
                      Coba lagi
                    </Button>
                    <Button size="sm" onClick={relink}>
                      Cari file video
                    </Button>
                  </div>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  src={mediaUrl(project.sourcePath)}
                  controls
                  preload="metadata"
                  className="aspect-video w-full bg-black"
                  onError={() => setVideoError(true)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    setCurrentTime(t)
                    if (stopAt.current !== null && t >= stopAt.current) {
                      e.currentTarget.pause()
                      stopAt.current = null
                    }
                  }}
                />
              )}
              <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-2">
                <Button size="sm" variant="ghost" onClick={() => (playing ? videoRef.current?.pause() : void videoRef.current?.play())}>
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                <span className="font-mono text-xs text-slate-600">
                  {formatClock(currentTime, true)} / {formatClock(project.probe.duration)}
                </span>
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => createClip(currentTime, Math.min(project.probe.duration, currentTime + 30))} title="Buat klip 30 detik dari posisi sekarang">
                  + Klip dari sini
                </Button>
              </div>
            </div>
          </Card>

          <Card title={`Klip (${project.clips.length})`} subtitle={project.clips.length ? 'Klik untuk memutar.' : undefined}>
            {!project.clips.length ? (
              <p className="text-xs text-slate-500">Belum ada klip. Tandai kalimat di transkrip atau buat manual di tab Klip.</p>
            ) : (
              <ul className="max-h-72 space-y-1 overflow-y-auto">
                {project.clips.map((c, i) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => playClip(c)} className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-slate-50', currentTime >= c.start && currentTime <= c.end && 'bg-brand-50')}>
                      <span className="w-5 text-[11px] text-slate-400">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-slate-800">{c.title || 'Tanpa judul'}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {formatClock(c.start)} · {Math.round(clipDuration(c))} dtk
                        </span>
                      </span>
                      {clipStatusBadge(c)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="min-w-0">
          <Tabs value={tab} onChange={setTab} tabs={tabs} />
          {tab === 'transkrip' && (
            <div className="space-y-4">
              {!segments.length ? (
                <TranscribePanel project={project} onProject={(p) => setProject((cur) => (cur ? { ...cur, transcript: p.transcript } : p))} />
              ) : (
                <>
                  <Card className="h-[calc(100vh-230px)] min-h-[480px]">
                    <div className="h-[calc(100vh-270px)] min-h-[440px]">
                      <TranscriptEditor
                        projectId={project.id}
                        projectName={project.name}
                        segments={segments}
                        onChange={setSegments}
                        currentTime={currentTime}
                        onSeek={seek}
                        onCreateClip={createClip}
                        sourceDuration={project.probe.duration}
                      />
                    </div>
                  </Card>
                  <details className="rounded-xl border border-slate-200 bg-white px-5 py-3">
                    <summary className="cursor-pointer text-sm font-semibold text-slate-700">Transkripsi ulang atau impor SRT</summary>
                    <div className="mt-3">
                      <TranscribePanel project={project} onProject={(p) => setProject((cur) => (cur ? { ...cur, transcript: p.transcript } : p))} />
                    </div>
                  </details>
                </>
              )}
            </div>
          )}
          {tab === 'klip' && <ClipsPanel project={project} update={update} currentTime={currentTime} onPlayClip={playClip} selected={selected} setSelected={setSelected} />}
          {tab === 'ekspor' && (
            <ExportPanel
              project={project}
              options={options}
              setOptions={setOptions}
              selected={selected}
              jobId={jobId}
              beforeExport={saveNow}
              onJob={(j: Job) => setJobId(j.id)}
            />
          )}
        </div>
      </div>
      {!project.clips.length && segments.length > 0 && tab === 'transkrip' && (
        <p className="mt-3 flex items-center gap-1 text-xs text-slate-400">
          <Clapperboard className="h-3.5 w-3.5" /> Tip: cari kata kunci, lalu tandai bendera awal & akhir untuk membuat klip.
        </p>
      )}
    </div>
  )
}
