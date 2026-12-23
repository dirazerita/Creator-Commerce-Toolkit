// Daftar proyek AI Clipper + impor video panjang.
import { useState } from 'react'
import { AlertTriangle, Clapperboard, FileVideo, FolderOpen, Trash2 } from 'lucide-react'
import { VIDEO_EXTENSIONS } from '@shared/constants'
import { call, formatDateTime, formatDuration, useAsync } from '@/lib/api'
import { Alert, Badge, Button, Card, DropZone, EmptyState, Spinner, useAction } from '@/components/ui'
import type { ClipperProject, ClipperProjectSummary } from '../../../../main/modules/clipper/shared'

export function ProjectList({ onOpen }: { onOpen: (id: string) => void }) {
  const act = useAction()
  const { data, loading, error, reload } = useAsync(() => call<ClipperProjectSummary[]>('clipper:listProjects'), [])
  const [busy, setBusy] = useState(false)

  const importVideo = async (paths: string[]) => {
    const p = paths.find((x) => VIDEO_EXTENSIONS.some((e) => x.toLowerCase().endsWith(e)))
    if (!p) {
      await act(async () => {
        throw new Error('Pilih file video MP4, MOV, MKV, atau WEBM.')
      })
      return
    }
    setBusy(true)
    const project = await act(() => call<ClipperProject>('clipper:createProject', p), 'Video diimpor sebagai proyek baru.')
    setBusy(false)
    if (project) onOpen(project.id)
  }

  const browse = async () => {
    const files = await call<string[]>('dialog:openFiles', { title: 'Pilih video panjang', filters: [{ name: 'Video', extensions: VIDEO_EXTENSIONS.map((e) => e.slice(1)) }] })
    if (files.length) await importVideo(files)
  }

  const remove = async (p: ClipperProjectSummary) => {
    if (!window.confirm(`Hapus proyek "${p.name}"? Transkrip dan daftar klip akan dihapus. File video asli dan hasil ekspor tidak ikut terhapus.`)) return
    await act(() => call('clipper:deleteProject', p.id), 'Proyek dihapus.')
    reload()
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card title="Proyek Anda" subtitle="Transkrip disimpan di proyek, jadi tidak perlu diproses ulang.">
        {loading ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : error ? (
          <Alert tone="error">{error}</Alert>
        ) : !data?.length ? (
          <EmptyState icon={<Clapperboard className="h-8 w-8" />} title="Belum ada proyek" description="Impor video panjang Anda (podcast, webinar, rekaman live) untuk mulai membuat klip pendek bersubtitle." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <FileVideo className="h-5 w-5" />
                </div>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(p.id)}>
                  <p className="truncate text-sm font-semibold text-slate-800 hover:text-brand-700">{p.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{formatDuration(p.duration)}</span>
                    <span>·</span>
                    <span>{p.clipCount} klip</span>
                    <span>·</span>
                    <span>diubah {formatDateTime(p.updatedAt)}</span>
                    {p.hasTranscript ? <Badge tone="green">Transkrip {p.segmentCount} segmen</Badge> : <Badge>Belum ditranskripsi</Badge>}
                    {!p.sourceExists && (
                      <Badge tone="amber">
                        <AlertTriangle className="h-3 w-3" />
                        Video sumber hilang
                      </Badge>
                    )}
                  </p>
                </button>
                <Button size="sm" variant="secondary" icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={() => onOpen(p.id)}>
                  Buka
                </Button>
                <Button size="sm" variant="ghost" title="Hapus proyek" onClick={() => remove(p)}>
                  <Trash2 className="h-4 w-4 text-rose-500" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="space-y-4">
        <Card title="Impor video panjang">
          {busy ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Spinner /> Membaca video…
            </div>
          ) : (
            <DropZone title="Seret video ke sini" description="atau klik untuk memilih file (MP4, MOV, MKV, WEBM)" onPaths={importVideo} onBrowse={browse} />
          )}
        </Card>
        <Alert tone="info" title="Hanya video milik Anda">
          Gunakan rekaman sendiri atau yang Anda punya hak pakainya. Aplikasi ini tidak mengunduh video dari platform dan tidak menjanjikan klip viral.
        </Alert>
      </div>
    </div>
  )
}
