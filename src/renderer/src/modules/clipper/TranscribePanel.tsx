// Panel transkripsi: status whisper.cpp & model, unduh model, mulai/batal transkripsi, impor SRT.
import { useState } from 'react'
import { CheckCircle2, Download, FileText, Mic, Square, Trash2 } from 'lucide-react'
import type { WhisperModelSize } from '@shared/types'
import { call, formatEta } from '@/lib/api'
import { useNav } from '@/lib/nav'
import { Alert, Badge, Button, Card, Field, ProgressBar, Select, useAction } from '@/components/ui'
import { TRANSCRIBE_LANGUAGES, type ClipperProject, type ClipperStatus } from '../../../../main/modules/clipper/shared'
import { useClipperProgress, useClipperStatus } from './hooks'

type ModelProgress = Record<string, { progress: number; receivedMb: number; totalMb: number }>

export function ModelManager({ status, onStatus, compact }: { status: ClipperStatus; onStatus: (s: ClipperStatus) => void; compact?: boolean }) {
  const act = useAction()
  const [dl, setDl] = useState<ModelProgress>({})
  useClipperProgress((p) => {
    if (p.type !== 'model') return
    setDl((prev) => {
      const next = { ...prev }
      if (p.done) delete next[p.size]
      else next[p.size] = { progress: p.progress, receivedMb: p.receivedMb, totalMb: p.totalMb }
      return next
    })
  })
  const download = async (size: WhisperModelSize) => {
    setDl((prev) => ({ ...prev, [size]: { progress: 0, receivedMb: 0, totalMb: 0 } }))
    const s = await act(() => call<ClipperStatus>('clipper:downloadModel', size), 'Model subtitle siap dipakai.')
    if (s) onStatus(s)
    setDl((prev) => {
      const next = { ...prev }
      delete next[size]
      return next
    })
  }
  return (
    <div className="space-y-2">
      {status.models.map((m) => {
        const d = dl[m.size]
        const selected = status.selectedModel === m.size
        return (
          <div key={m.size} className={`rounded-lg border px-3 py-2.5 ${selected ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200'}`}>
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <input type="radio" className="accent-brand-600" checked={selected} onChange={async () => {
                  const s = await act(() => call<ClipperStatus>('clipper:setModel', m.size))
                  if (s) onStatus(s)
                }} />
                <span className="text-sm font-semibold text-slate-800">{m.label}</span>
                <span className="text-xs text-slate-400">± {m.approxMb} MB</span>
                {m.downloaded && (
                  <Badge tone="green">
                    <CheckCircle2 className="h-3 w-3" />
                    Terunduh
                  </Badge>
                )}
              </label>
              {d ? (
                <Button size="sm" variant="ghost" icon={<Square className="h-3.5 w-3.5" />} onClick={() => call('clipper:cancelDownload', m.size)}>
                  Batal
                </Button>
              ) : m.downloaded ? (
                !compact && (
                  <Button size="sm" variant="ghost" title="Hapus model untuk menghemat ruang" onClick={async () => {
                    if (!window.confirm(`Hapus model ${m.label}? Anda bisa mengunduhnya lagi kapan saja.`)) return
                    const s = await act(() => call<ClipperStatus>('clipper:deleteModel', m.size), 'Model dihapus.')
                    if (s) onStatus(s)
                  }}>
                    <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                  </Button>
                )
              ) : (
                <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(m.size)}>
                  Unduh
                </Button>
              )}
            </div>
            {!compact && <p className="mt-0.5 pl-6 text-xs text-slate-500">{m.note}</p>}
            {d && (
              <div className="mt-2 pl-6">
                <ProgressBar value={d.progress} />
                <p className="mt-1 text-[11px] text-slate-500">
                  Mengunduh… {d.receivedMb} / {d.totalMb || m.approxMb} MB ({Math.round(d.progress * 100)}%)
                </p>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

interface TranscribeProgress {
  progress: number
  message: string
  etaSeconds?: number
}

export function TranscribePanel({ project, onProject }: { project: ClipperProject; onProject: (p: ClipperProject) => void }) {
  const act = useAction()
  const nav = useNav()
  const { status, setStatus } = useClipperStatus()
  const [language, setLanguage] = useState(project.transcript?.language && project.transcript.language !== 'auto' ? project.transcript.language : 'id')
  const [running, setRunning] = useState<TranscribeProgress | null>(null)
  const [lastError, setLastError] = useState<string>()

  useClipperProgress((p) => {
    if (p.type !== 'transcribe' || p.projectId !== project.id) return
    if (p.done) {
      setRunning(null)
      if (p.error && !/Dibatalkan/i.test(p.error)) setLastError(p.error)
      return
    }
    setRunning({ progress: p.progress, message: p.message, etaSeconds: p.etaSeconds })
  })

  const start = async () => {
    if (!status) return
    if (project.transcript?.segments.length && !window.confirm('Transkrip yang ada (beserta hasil edit) akan diganti. Lanjutkan?')) return
    setLastError(undefined)
    setRunning({ progress: 0, message: 'Memulai…' })
    try {
      const p = await call<ClipperProject>('clipper:transcribe', project.id, { model: status.selectedModel, language })
      onProject(p)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/Dibatalkan/i.test(msg)) setLastError(msg)
    } finally {
      setRunning(null)
      call<ClipperStatus>('clipper:status').then(setStatus).catch(() => undefined)
    }
  }

  const importSrt = async () => {
    const files = await call<string[]>('dialog:openFiles', { title: 'Pilih file SRT', filters: [{ name: 'Subtitle SRT', extensions: ['srt'] }] })
    if (!files[0]) return
    if (project.transcript?.segments.length && !window.confirm('Transkrip yang ada akan diganti dengan isi file SRT. Lanjutkan?')) return
    const p = await act(() => call<ClipperProject>('clipper:importSrt', project.id, files[0]), 'File SRT diimpor sebagai transkrip.')
    if (p) onProject(p)
  }

  if (!status) return null
  const model = status.models.find((m) => m.size === status.selectedModel)

  return (
    <Card title="Transkripsi lokal" subtitle="Diproses di komputer Anda dengan whisper.cpp. Akurasi bergantung kualitas audio dan model yang dipilih.">
      <div className="space-y-4">
        {!status.whisper.ok && (
          <Alert tone="warning" title="whisper.cpp belum tersedia">
            {status.whisper.message}{' '}
            <button type="button" className="font-semibold underline" onClick={() => nav('settings')}>
              Buka Pengaturan
            </button>
          </Alert>
        )}
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
          <Field label="Model subtitle" hint="Model diunduh sekali saat pertama dipakai, lalu disimpan di komputer.">
            <ModelManager status={status} onStatus={setStatus} />
          </Field>
          <div className="space-y-3">
            <Field label="Bahasa audio">
              <Select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={!!running}>
                {TRANSCRIBE_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
            {running ? (
              <Button variant="danger" className="w-full" icon={<Square className="h-4 w-4" />} onClick={() => call('clipper:cancelTranscribe', project.id)}>
                Batalkan
              </Button>
            ) : (
              <Button variant="primary" className="w-full" icon={<Mic className="h-4 w-4" />} disabled={!status.whisper.ok} onClick={start}>
                {project.transcript ? 'Transkripsi ulang' : 'Mulai transkripsi'}
              </Button>
            )}
            {!model?.downloaded && status.whisper.ok && !running && <p className="text-[11px] text-slate-500">Model {model?.label} akan diunduh otomatis (± {model?.approxMb} MB).</p>}
            <Button variant="secondary" className="w-full" icon={<FileText className="h-4 w-4" />} onClick={importSrt} disabled={!!running}>
              Impor SRT sebagai transkrip
            </Button>
          </div>
        </div>
        {running && (
          <div className="rounded-lg border border-brand-100 bg-brand-50/40 p-3">
            <div className="mb-1.5 flex justify-between text-xs text-slate-600">
              <span>{running.message}</span>
              <span>{formatEta(running.etaSeconds)}</span>
            </div>
            <ProgressBar value={running.progress} />
            <p className="mt-1.5 text-[11px] text-slate-500">Video 1 jam bisa memakan waktu beberapa menit hingga lebih lama, tergantung model dan prosesor. Anda boleh berpindah halaman.</p>
          </div>
        )}
        {lastError && <Alert tone="error" title="Transkripsi gagal">{lastError}</Alert>}
        {project.transcript && !running && (
          <p className="text-xs text-slate-500">
            Transkrip tersimpan: {project.transcript.segments.length} segmen · sumber {project.transcript.source === 'srt' ? 'file SRT' : `whisper (${project.transcript.model})`} · bahasa {project.transcript.language}
            {project.transcript.elapsed ? ` · ${Math.round(project.transcript.elapsed)} detik proses` : ''}
          </p>
        )}
      </div>
    </Card>
  )
}
