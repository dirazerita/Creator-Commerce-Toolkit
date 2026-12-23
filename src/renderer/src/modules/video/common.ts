// Tipe, util, dan hook bersama halaman Batch Video Affiliate Studio.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TemplateVars } from '@shared/template'
import { listVariables } from '@shared/template'
import { call } from '@/lib/api'
import type { ProbedVideo, Product, VideoSettings } from '../../../../main/modules/video/types'
import { mergeVideoSettings } from '../../../../main/modules/video/types'
import { PRODUCT_VARS } from '../../../../main/modules/video/logic'

export type { ProbedVideo, Product, VideoSettings, TemplateVars }

export interface VideoEntry {
  path: string
  selected: boolean
  productId?: string
}

/** Cache hasil probe selama sesi aplikasi (tetap ada saat pindah halaman). */
export const probeCache = new Map<string, ProbedVideo>()

export function fileName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

export function ratioLabel(w: number, h: number): string {
  if (!w || !h) return '-'
  const r = w / h
  const known: [number, string][] = [
    [9 / 16, '9:16'],
    [16 / 9, '16:9'],
    [1, '1:1'],
    [4 / 5, '4:5'],
    [3 / 4, '3:4'],
    [4 / 3, '4:3'],
    [2 / 3, '2:3'],
    [21 / 9, '21:9']
  ]
  const hit = known.find(([v]) => Math.abs(v - r) / v < 0.03)
  return hit ? hit[1] : r >= 1 ? `${r.toFixed(2)}:1` : `1:${(1 / r).toFixed(2)}`
}

/** Template memakai variabel produk? */
export function usesProductVars(...templates: string[]): boolean {
  return templates.some((t) => listVariables(t ?? '').some((v) => PRODUCT_VARS.includes(v)))
}

export const HOOK_VARS = ['nama_produk', 'harga', 'komisi', 'toko', 'platform', 'akun', 'tanggal', 'sku']
export const CAPTION_VARS = ['nama_produk', 'harga', 'komisi', 'toko', 'link', 'platform', 'akun', 'tanggal', 'sku']

/** Muat pengaturan modul dari main process dan simpan otomatis (ditunda) setiap kali berubah. */
export function useVideoSettings(): { settings: VideoSettings | null; update: (fn: (s: VideoSettings) => VideoSettings) => void; replace: (s: VideoSettings) => void } {
  const [settings, setSettings] = useState<VideoSettings | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef<VideoSettings | null>(null)

  useEffect(() => {
    let alive = true
    call<VideoSettings>('video:getSettings')
      .then((s) => alive && setSettings(mergeVideoSettings(s)))
      .catch(() => alive && setSettings(mergeVideoSettings(null)))
    return () => {
      alive = false
      if (timer.current && latest.current) {
        clearTimeout(timer.current)
        void call('video:saveSettings', latest.current).catch(() => undefined)
      }
    }
  }, [])

  const schedule = useCallback((next: VideoSettings) => {
    latest.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void call('video:saveSettings', next).catch(() => undefined)
    }, 700)
  }, [])

  const update = useCallback(
    (fn: (s: VideoSettings) => VideoSettings) => {
      setSettings((prev) => {
        if (!prev) return prev
        const next = fn(prev)
        schedule(next)
        return next
      })
    },
    [schedule]
  )

  const replace = useCallback(
    (s: VideoSettings) => {
      const next = mergeVideoSettings(s)
      setSettings(next)
      schedule(next)
    },
    [schedule]
  )

  return { settings, update, replace }
}

/** Nilai yang tertunda (debounce) untuk memicu permintaan berat seperti ekstraksi frame. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}
