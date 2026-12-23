// Hook & util kecil untuk halaman AI Clipper.
import { useCallback, useEffect, useRef, useState } from 'react'
import { call } from '@/lib/api'
import type { ClipperProgress, ClipperStatus } from '../../../../main/modules/clipper/shared'

export type { ClipperProgress, ClipperStatus }

/** Dengarkan event clipper:progress dari main process. */
export function useClipperProgress(handler: (p: ClipperProgress) => void): void {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const off = window.cct.on('clipper:progress', (payload) => ref.current(payload as ClipperProgress))
    return off
  }, [])
}

/** Status whisper.cpp dan model, ikut diperbarui saat unduhan model selesai. */
export function useClipperStatus(): { status: ClipperStatus | undefined; reload: () => void; setStatus: (s: ClipperStatus) => void } {
  const [status, setStatus] = useState<ClipperStatus>()
  const reload = useCallback(() => {
    call<ClipperStatus>('clipper:status').then(setStatus).catch(() => undefined)
  }, [])
  useEffect(() => {
    reload()
  }, [reload])
  useClipperProgress((p) => {
    if (p.type === 'model' && p.done) reload()
  })
  return { status, reload, setStatus }
}

/** Debounce nilai. */
export function useDebouncedEffect(fn: () => void, deps: unknown[], ms: number): void {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const t = setTimeout(() => ref.current(), ms)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function fmtSec(sec: number): string {
  if (!Number.isFinite(sec)) return '-'
  return sec >= 60 ? `${Math.floor(sec / 60)}m ${String(Math.round(sec % 60)).padStart(2, '0')}d` : `${sec.toFixed(1)} dtk`
}
