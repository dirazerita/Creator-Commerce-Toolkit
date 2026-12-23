import { useState } from 'react'
import { ListChecks, Trash2 } from 'lucide-react'
import type { Job, JobSummary, ModuleId } from '@shared/types'
import { call, formatDateTime, useActiveJobs, useAsync } from '@/lib/api'
import { JobPanel } from '@/components/JobPanel'
import { Badge, Button, Card, EmptyState, Modal, PageHeader, Select, Spinner, useAction } from '@/components/ui'

const MODULE_LABEL: Record<ModuleId, string> = { video: 'Batch Video', clipper: 'AI Clipper', seller: 'Seller Listing' }

export default function Queue() {
  const active = useActiveJobs()
  const [filter, setFilter] = useState<ModuleId | ''>('')
  const history = useAsync(() => call<JobSummary[]>('jobs:history', 200, filter || undefined), [filter, active.filter((j) => j.status === 'selesai' || j.status === 'dibatalkan').length])
  const [detail, setDetail] = useState<Job | null>(null)
  const act = useAction()
  const running = active.filter((j) => j.status === 'proses' || j.status === 'menunggu')

  return (
    <div>
      <PageHeader title="Antrean & Riwayat" description="Pantau progres batch, batalkan, ulangi yang gagal, salin log untuk support, dan buka folder hasil." icon={<ListChecks className="h-5 w-5" />} />
      <div className="space-y-4">
        {running.length === 0 ? (
          <Card title="Sedang berjalan">
            <p className="text-sm text-slate-500">Tidak ada pekerjaan yang sedang berjalan.</p>
          </Card>
        ) : (
          running.map((j) => <JobPanel key={j.id} job={j} />)
        )}

        <Card
          title="Riwayat pekerjaan"
          actions={
            <>
              <Select value={filter} onChange={(e) => setFilter(e.target.value as ModuleId | '')} className="h-8 w-44 py-1 text-xs">
                <option value="">Semua modul</option>
                <option value="video">Batch Video</option>
                <option value="clipper">AI Clipper</option>
                <option value="seller">Seller Listing</option>
              </Select>
              <Button
                size="sm"
                variant="danger"
                icon={<Trash2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  if (confirm('Hapus semua riwayat? File hasil tidak ikut terhapus.')) void act(() => call('jobs:clearHistory'), 'Riwayat dihapus.').then(history.reload)
                }}
              >
                Hapus riwayat
              </Button>
            </>
          }
        >
          {history.loading && !history.data ? (
            <Spinner />
          ) : !history.data?.length ? (
            <EmptyState title="Belum ada riwayat" description="Pekerjaan yang selesai akan muncul di sini." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="pb-2 font-semibold">Waktu</th>
                  <th className="pb-2 font-semibold">Nama</th>
                  <th className="pb-2 font-semibold">Modul</th>
                  <th className="pb-2 font-semibold">Hasil</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.data.map((h) => (
                  <tr key={h.id} className="border-t border-slate-100">
                    <td className="py-2 pr-3 text-xs text-slate-500">{formatDateTime(h.createdAt)}</td>
                    <td className="max-w-sm truncate py-2 pr-3 font-medium text-slate-800">{h.name}</td>
                    <td className="py-2 pr-3 text-slate-600">{MODULE_LABEL[h.module]}</td>
                    <td className="py-2 pr-3">
                      {h.status === 'proses' || h.status === 'menunggu' ? (
                        <Badge tone="brand">Berjalan</Badge>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          <Badge tone="green">{h.ok} berhasil</Badge>
                          {h.failed > 0 && <Badge tone="red">{h.failed} gagal</Badge>}
                          {h.cancelled > 0 && <Badge>{h.cancelled} batal</Badge>}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => act(async () => setDetail(await call<Job>('jobs:get', h.id)))}>
                          Detail
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => act(() => call('app:openPath', h.outputDir))}>
                          Folder
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => act(() => call('jobs:deleteHistory', h.id)).then(history.reload)} aria-label="Hapus">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <Modal open={!!detail} onClose={() => setDetail(null)} title="Detail pekerjaan" wide>
        {detail && <JobPanel job={detail} onRetry={(j) => setDetail(j)} />}
      </Modal>
    </div>
  )
}
