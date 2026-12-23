// Komponen kecil yang dipakai beberapa tab modul seller.
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react'
import { parseNumber, formatRupiah } from '@shared/template'
import { mediaUrl } from '@/lib/api'
import { Badge, Button, Modal, cx } from '@/components/ui'
import type { Issue } from './model'

/** Sel tabel yang bisa diklik untuk diedit. Enter menyimpan, Esc membatalkan. */
export function EditableCell({
  value,
  display,
  onSave,
  numeric,
  placeholder,
  className,
  title
}: {
  value: string | number | null
  display?: ReactNode
  onSave: (v: string) => void
  numeric?: boolean
  placeholder?: string
  className?: string
  title?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const text = value === null || value === undefined ? '' : String(value)
  if (!editing) {
    return (
      <button
        type="button"
        title={title ?? 'Klik untuk mengubah'}
        onClick={() => {
          setDraft(text)
          setEditing(true)
        }}
        className={cx('block w-full truncate rounded px-1.5 py-1 text-left hover:bg-brand-50 hover:ring-1 hover:ring-brand-200', numeric && 'text-right tabular-nums', className)}
      >
        {text === '' ? <span className="text-slate-300">{placeholder ?? '—'}</span> : (display ?? text)}
      </button>
    )
  }
  const commit = () => {
    setEditing(false)
    if (draft !== text) onSave(draft)
  }
  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(false)
      }}
      className={cx('w-full rounded border border-brand-300 bg-white px-1.5 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-brand-100', numeric && 'text-right')}
    />
  )
}

/** Ubah teks input sel angka menjadi angka atau null (kosong). */
export function toNumOrNull(v: string): number | null {
  if (!v.trim()) return null
  const n = parseNumber(v)
  return Number.isFinite(n) ? n : null
}

export function rp(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '' : formatRupiah(n)
}

export function usePaged<T>(items: T[], pageSize = 100): { pageItems: T[]; page: number; pages: number; setPage: (p: number) => void; start: number } {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / pageSize))
  useEffect(() => {
    if (page > pages - 1) setPage(pages - 1)
  }, [page, pages])
  const p = Math.min(page, pages - 1)
  const pageItems = useMemo(() => items.slice(p * pageSize, p * pageSize + pageSize), [items, p, pageSize])
  return { pageItems, page: p, pages, setPage, start: p * pageSize }
}

export function Pager({ page, pages, setPage, total, start, count }: { page: number; pages: number; setPage: (p: number) => void; total: number; start: number; count: number }) {
  if (total === 0) return null
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
      <span>
        Baris {start + 1}–{start + count} dari {total}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)} icon={<ChevronLeft className="h-3.5 w-3.5" />}>
            Sebelumnya
          </Button>
          <span className="px-2 font-semibold text-slate-700">
            {page + 1}/{pages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
            Berikutnya <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  )
}

export const Thumb = memo(function Thumb({ path, size = 40, onClick }: { path?: string; size?: number; onClick?: () => void }) {
  const [err, setErr] = useState(false)
  if (!path || err) {
    return (
      <div className="flex items-center justify-center rounded-md bg-slate-100 text-slate-300" style={{ width: size, height: size }}>
        <ImageOff className="h-4 w-4" />
      </div>
    )
  }
  return <img src={mediaUrl(path)} loading="lazy" decoding="async" onError={() => setErr(true)} onClick={onClick} className={cx('rounded-md border border-slate-200 bg-white object-cover', onClick && 'cursor-zoom-in')} style={{ width: size, height: size }} alt="" />
})

export function IssueBadge({ issues }: { issues?: Issue[] }) {
  if (!issues || issues.length === 0) return <Badge tone="green">OK</Badge>
  const err = issues.filter((i) => i.level === 'error').length
  const title = issues.map((i) => `• ${i.message}`).join('\n')
  return (
    <span title={title}>
      {err ? <Badge tone="red">{err} masalah</Badge> : <Badge tone="amber">{issues.length} catatan</Badge>}
    </span>
  )
}

export function ConfirmModal({ open, title, children, confirmLabel = 'Ya, lanjutkan', danger, onConfirm, onClose, busy }: { open: boolean; title: string; children: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; busy?: boolean }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Batal</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-600">{children}</div>
    </Modal>
  )
}

/** Teks cakupan aksi massal: SKU terpilih atau semua. */
export function scopeText(selected: number, total: number): string {
  return selected > 0 ? `${selected} SKU terpilih` : `semua ${total} SKU`
}

export function PhotoZoom({ path, onClose }: { path: string | null; onClose: () => void }) {
  return (
    <Modal open={!!path} onClose={onClose} title={path ? path.split(/[\\/]/).pop() ?? '' : ''} wide>
      {path && <img src={mediaUrl(path)} className="mx-auto max-h-[70vh] rounded-lg border border-slate-200" alt="" />}
    </Modal>
  )
}
