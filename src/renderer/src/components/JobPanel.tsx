// Panel progres satu pekerjaan batch: progres per item & keseluruhan, ETA, batal, laporan akhir, ulangi yang gagal, salin log.
import { useMemo, useState } from 'react'
import { Ban, CheckCircle2, Clock, ClipboardCopy, FolderOpen, Loader2, RotateCcw, XCircle } from 'lucide-react'
import type { Job, JobItem } from '@shared/types'
import { call, formatEta, basename, dirname } from '@/lib/api'
import { Badge, Button, Card, ProgressBar, cx, useAction, useToast } from './ui'

export function itemStatusBadge(item: JobItem) {
  switch (item.status) {
    case 'berhasil':
      return <Badge tone="green"><CheckCircle2 className="h-3 w-3" />Berhasil</Badge>
    case 'gagal':
      return <Badge tone="red"><XCircle className="h-3 w-3" />Gagal</Badge>
    case 'proses':
      return <Badge tone="brand"><Loader2 className="h-3 w-3 animate-spin" />Proses</Badge>
    case 'dibatalkan':
      return <Badge tone="slate"><Ban className="h-3 w-3" />Dibatalkan</Badge>
    default:
      return <Badge tone="slate"><Clock className="h-3 w-3" />Menunggu</Badge>
  }
}

export function JobPanel({ job, onRetry, title, compact }: { job: Job; onRetry?: (newJob: Job) => void; title?: string; compact?: boolean }) {
  const act = useAction()
  const toast = useToast()
  const [showAll, setShowAll] = useState(false)
  const counts = useMemo(() => {
    const c = { ok: 0, failed: 0, cancelled: 0, running: 0, waiting: 0 }
    for (const i of job.items) {
      if (i.status === 'berhasil') c.ok++
      else if (i.status === 'gagal') c.failed++
      else if (i.status === 'dibatalkan') c.cancelled++
      else if (i.status === 'proses') c.running++
      else c.waiting++
    }
    return c
  }, [job])
  const done = job.status === 'selesai' || job.status === 'dibatalkan'
  const items = showAll || job.items.length <= 30 ? job.items : job.items.slice(0, 30)

  return (
    <Card
      title={title ?? job.name}
      subtitle={
        done ? (
          <span>
            Selesai — berhasil <b className="text-emerald-700">{counts.ok}</b>, gagal <b className="text-rose-700">{counts.failed}</b>
            {counts.cancelled ? `, dibatalkan ${counts.cancelled}` : ''} dari {job.items.length}
          </span>
        ) : (
          <span>
            {job.status === 'menunggu' ? 'Menunggu antrean…' : `Memproses ${counts.ok + counts.failed + counts.cancelled}/${job.items.length}`} {formatEta(job.etaSeconds)}
          </span>
        )
      }
      actions={
        <>
          {!done && (
            <Button size="sm" variant="danger" icon={<Ban className="h-3.5 w-3.5" />} onClick={() => act(() => call('jobs:cancel', job.id), 'Pekerjaan dibatalkan.')}>
              Batalkan semua
            </Button>
          )}
          {done && (counts.failed > 0 || counts.cancelled > 0) && (
            <Button
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() =>
                act(async () => {
                  const j = await call<Job>('jobs:retryFailed', job.id)
                  onRetry?.(j)
                  return j
                }, 'Item yang gagal dimasukkan ulang ke antrean.')
              }
            >
              Ulangi yang gagal
            </Button>
          )}
          <Button
            size="sm"
            icon={<ClipboardCopy className="h-3.5 w-3.5" />}
            onClick={async () => {
              const text = await call<string>('jobs:log', job.id)
              await call('app:copyText', text)
              toast.success('Log disalin. Tempel ke chat support bila perlu bantuan.')
            }}
          >
            Salin log
          </Button>
          <Button size="sm" variant={done ? 'primary' : 'secondary'} icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={() => act(() => call('app:openPath', job.outputDir))}>
            Buka folder hasil
          </Button>
        </>
      }
    >
      <ProgressBar value={job.progress} tone={done ? (counts.failed ? 'red' : 'green') : 'brand'} />
      {!compact && (
        <div className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-slate-100">
          <table className="w-full text-sm">
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b border-slate-100 last:border-0">
                  <td className="w-28 px-3 py-2">{itemStatusBadge(item)}</td>
                  <td className="px-3 py-2">
                    <div className="truncate font-medium text-slate-800" title={item.label}>
                      {item.label}
                    </div>
                    {item.error && <div className="mt-0.5 text-xs text-rose-600">{item.error}</div>}
                    {item.status === 'proses' && <ProgressBar value={item.progress} className="mt-1.5 h-1.5" />}
                    {item.status === 'berhasil' && item.outputs.length > 0 && (
                      <div className="mt-0.5 truncate text-xs text-slate-500" title={item.outputs.join('\n')}>
                        {item.outputs.length} file · {basename(item.outputs[0])}
                        {item.outputs.length > 1 ? ` +${item.outputs.length - 1}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="w-24 px-3 py-2 text-right">
                    {(item.status === 'menunggu' || item.status === 'proses') && (
                      <button type="button" className="text-xs font-semibold text-rose-600 hover:underline" onClick={() => act(() => call('jobs:cancelItem', job.id, item.id))}>
                        Batal
                      </button>
                    )}
                    {item.status === 'berhasil' && item.outputs[0] && (
                      <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={() => act(() => call('app:openPath', dirname(item.outputs[0])))}>
                        Buka
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!showAll && job.items.length > 30 && (
            <button type="button" className={cx('w-full py-2 text-xs font-semibold text-brand-700 hover:bg-slate-50')} onClick={() => setShowAll(true)}>
              Tampilkan semua {job.items.length} item
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
