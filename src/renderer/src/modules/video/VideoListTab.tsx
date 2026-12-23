// Tab 1: impor video (file/folder), info durasi/resolusi/rasio/ukuran, deteksi rusak, urutkan/hapus/pilih.
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Captions, Eye, FolderOpen, Loader2, Trash2, Video } from 'lucide-react'
import { VIDEO_EXTENSIONS } from '@shared/constants'
import { Badge, Button, Card, Checkbox, DropZone, EmptyState, Select } from '@/components/ui'
import { formatBytes, formatDuration } from '@/lib/api'
import { fileName, ratioLabel, type ProbedVideo, type VideoEntry } from './common'

type SortKey = 'nama' | 'durasi' | 'ukuran' | 'rusak'

export function VideoListTab({
  entries,
  infos,
  checking,
  onAddPaths,
  onBrowseFiles,
  onBrowseFolder,
  setEntries,
  onPreview
}: {
  entries: VideoEntry[]
  infos: Record<string, ProbedVideo>
  checking: number
  onAddPaths: (paths: string[]) => void
  onBrowseFiles: () => void
  onBrowseFolder: () => void
  setEntries: (fn: (prev: VideoEntry[]) => VideoEntry[]) => void
  onPreview: (path: string) => void
}) {
  const [sortKey, setSortKey] = useState<SortKey | ''>('')
  const selectedCount = entries.filter((e) => e.selected).length
  const broken = entries.filter((e) => infos[e.path] && !infos[e.path].ok).length
  const totalSize = useMemo(() => entries.reduce((a, e) => a + (infos[e.path]?.size ?? 0), 0), [entries, infos])
  const totalDur = useMemo(() => entries.filter((e) => e.selected).reduce((a, e) => a + (infos[e.path]?.duration ?? 0), 0), [entries, infos])

  const sortBy = (key: SortKey) => {
    setSortKey(key)
    setEntries((prev) => {
      const list = [...prev]
      const info = (e: VideoEntry) => infos[e.path]
      if (key === 'nama') list.sort((a, b) => fileName(a.path).localeCompare(fileName(b.path), 'id', { numeric: true }))
      if (key === 'durasi') list.sort((a, b) => (info(a)?.duration ?? 0) - (info(b)?.duration ?? 0))
      if (key === 'ukuran') list.sort((a, b) => (info(a)?.size ?? 0) - (info(b)?.size ?? 0))
      if (key === 'rusak') list.sort((a, b) => Number(info(a)?.ok ?? true) - Number(info(b)?.ok ?? true))
      return list
    })
  }

  const move = (i: number, d: number) =>
    setEntries((prev) => {
      const j = i + d
      if (j < 0 || j >= prev.length) return prev
      const list = [...prev]
      ;[list[i], list[j]] = [list[j], list[i]]
      return list
    })

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <DropZone title="Seret video atau folder ke sini" description="MP4, MOV, MKV, WEBM — isi subfolder ikut dibaca. Klik untuk memilih file." onPaths={onAddPaths} onBrowse={onBrowseFiles} accept={VIDEO_EXTENSIONS.join(', ')} />
        <div className="flex flex-col justify-center gap-2">
          <Button icon={<Video className="h-4 w-4" />} onClick={onBrowseFiles}>
            Pilih file video
          </Button>
          <Button icon={<FolderOpen className="h-4 w-4" />} onClick={onBrowseFolder}>
            Pilih folder
          </Button>
        </div>
      </div>

      {entries.length === 0 ? (
        <EmptyState icon={<Video className="h-8 w-8" />} title="Belum ada video" description="Tambahkan video affiliate milik Anda sendiri. Aplikasi tidak mengunduh video dari platform." />
      ) : (
        <Card
          title={`${entries.length} video · ${selectedCount} dipilih`}
          subtitle={
            <span>
              Total {formatBytes(totalSize)} · durasi dipilih {formatDuration(totalDur)}
              {checking > 0 && (
                <span className="ml-2 inline-flex items-center gap-1 text-brand-700">
                  <Loader2 className="h-3 w-3 animate-spin" /> memeriksa {checking} video…
                </span>
              )}
            </span>
          }
          actions={
            <>
              <Select value={sortKey} onChange={(e) => sortBy(e.target.value as SortKey)} className="h-8 w-40 py-1 text-xs">
                <option value="" disabled>
                  Urutkan…
                </option>
                <option value="nama">Nama file</option>
                <option value="durasi">Durasi</option>
                <option value="ukuran">Ukuran</option>
                <option value="rusak">Rusak di atas</option>
              </Select>
              <Button size="sm" variant="ghost" onClick={() => setEntries((prev) => prev.map((e) => ({ ...e, selected: !(infos[e.path] && !infos[e.path].ok) })))}>
                Pilih semua
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEntries((prev) => prev.map((e) => ({ ...e, selected: false })))}>
                Batal pilih
              </Button>
              {broken > 0 && (
                <Button size="sm" variant="danger" onClick={() => setEntries((prev) => prev.filter((e) => !(infos[e.path] && !infos[e.path].ok)))}>
                  Hapus {broken} rusak
                </Button>
              )}
              <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setEntries(() => [])}>
                Kosongkan
              </Button>
            </>
          }
        >
          <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-100">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2" />
                  <th className="px-3 py-2">Video</th>
                  <th className="px-3 py-2">Durasi</th>
                  <th className="px-3 py-2">Resolusi</th>
                  <th className="px-3 py-2">Rasio</th>
                  <th className="px-3 py-2">Ukuran</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="w-36 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => {
                  const info = infos[e.path]
                  const bad = info && !info.ok
                  return (
                    <tr key={e.path} className="border-t border-slate-100 hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <Checkbox checked={e.selected} onChange={(v) => setEntries((prev) => prev.map((x) => (x.path === e.path ? { ...x, selected: v } : x)))} />
                      </td>
                      <td className="max-w-[280px] px-3 py-2">
                        <div className="truncate font-medium text-slate-800" title={e.path}>
                          <span className="mr-1.5 font-mono text-[11px] text-slate-400">{i + 1}.</span>
                          {fileName(e.path)}
                        </div>
                        <div className="truncate text-[11px] text-slate-400" title={e.path}>
                          {e.path}
                        </div>
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-600">{info?.ok ? formatDuration(info.duration) : '-'}</td>
                      <td className="px-3 py-2 tabular-nums text-slate-600">{info?.ok ? `${info.width}×${info.height}` : '-'}</td>
                      <td className="px-3 py-2 text-slate-600">{info?.ok ? ratioLabel(info.width, info.height) : '-'}</td>
                      <td className="px-3 py-2 tabular-nums text-slate-600">{info ? formatBytes(info.size) : '-'}</td>
                      <td className="px-3 py-2">
                        {!info ? (
                          <Badge>
                            <Loader2 className="h-3 w-3 animate-spin" /> Memeriksa
                          </Badge>
                        ) : bad ? (
                          <span title={info.error}>
                            <Badge tone="red">Rusak</Badge>
                            <div className="mt-0.5 max-w-[180px] text-[11px] leading-tight text-rose-600">{info.error}</div>
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            <Badge tone="green">Siap</Badge>
                            {!info.hasAudio && <Badge tone="amber">Tanpa audio</Badge>}
                            {info.srtPath && (
                              <Badge tone="blue">
                                <Captions className="h-3 w-3" /> SRT
                              </Badge>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-0.5">
                          <IconBtn title="Pratinjau" disabled={!info?.ok} onClick={() => onPreview(e.path)}>
                            <Eye className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn title="Naik" disabled={i === 0} onClick={() => move(i, -1)}>
                            <ArrowUp className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn title="Turun" disabled={i === entries.length - 1} onClick={() => move(i, 1)}>
                            <ArrowDown className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn title="Hapus dari daftar" onClick={() => setEntries((prev) => prev.filter((x) => x.path !== e.path))}>
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </IconBtn>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">Urutan daftar menentukan nomor file ({'{nomor}'}) dan rotasi hook. Video rusak otomatis tidak dipilih.</p>
        </Card>
      )}
    </div>
  )
}

function IconBtn({ children, title, onClick, disabled }: { children: ReactNode; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30">
      {children}
    </button>
  )
}
