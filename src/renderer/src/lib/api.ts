import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppStatus, IpcResult, Job } from '@shared/types'

/** Panggil handler main process. Melempar Error berisi pesan Bahasa Indonesia bila gagal. */
export async function call<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await window.cct.invoke(channel, ...args)) as IpcResult<T>
  if (!res || typeof res !== 'object' || !('ok' in res)) return res as T
  if (!res.ok) throw new Error(res.error)
  return res.data
}

/** URL untuk menampilkan file lokal (video/foto) di renderer. */
export function mediaUrl(filePath: string, bust?: string | number): string {
  if (!filePath) return ''
  return `cct-media://f/${encodeURIComponent(filePath)}${bust !== undefined ? `?v=${bust}` : ''}`
}

export function basename(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

export function dirname(p: string): string {
  const parts = p.split(/[\\/]/)
  parts.pop()
  return parts.join(p.includes('\\') ? '\\' : '/')
}

export function joinPath(...parts: string[]): string {
  const sep = parts.some((p) => p.includes('\\')) || window.cct.platform === 'win32' ? '\\' : '/'
  return parts
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') : p.replace(/^[\\/]+|[\\/]+$/g, '')))
    .join(sep)
}

export function formatBytes(n: number): string {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = n
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '-'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0) return `${h}j ${m}m`
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}d`
  return `${s} detik`
}

export function formatEta(sec?: number): string {
  if (sec === undefined) return ''
  if (sec < 5) return 'hampir selesai'
  return `± ${formatDuration(sec)} lagi`
}

export function formatDateTime(ts?: number): string {
  if (!ts) return '-'
  return new Date(ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Hook data async sederhana dengan reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; error: string | undefined; loading: boolean; reload: () => void; setData: (d: T) => void } {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const fnRef = useRef(fn)
  fnRef.current = fn
  useEffect(() => {
    let alive = true
    setLoading(true)
    fnRef
      .current()
      .then((d) => {
        if (alive) {
          setData(d)
          setError(undefined)
        }
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload, setData }
}

/** Pantau satu pekerjaan secara langsung. */
export function useJob(jobId: string | null | undefined): Job | null {
  const [job, setJob] = useState<Job | null>(null)
  useEffect(() => {
    if (!jobId) {
      setJob(null)
      return
    }
    let alive = true
    call<Job | null>('jobs:get', jobId).then((j) => alive && j && setJob(j))
    const off = window.cct.on('jobs:update', (payload) => {
      const j = payload as Job
      if (j.id === jobId && alive) setJob(j)
    })
    return () => {
      alive = false
      off()
    }
  }, [jobId])
  return job
}

/** Semua pekerjaan aktif (untuk halaman antrean dan indikator sidebar). */
export function useActiveJobs(): Job[] {
  const [jobs, setJobs] = useState<Job[]>([])
  useEffect(() => {
    let alive = true
    call<Job[]>('jobs:active').then((j) => alive && setJobs(j))
    const off = window.cct.on('jobs:update', (payload) => {
      const job = payload as Job
      setJobs((prev) => {
        const others = prev.filter((p) => p.id !== job.id)
        return [job, ...others].sort((a, b) => b.createdAt - a.createdAt)
      })
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return jobs
}

export function useAppStatus(): { status: AppStatus | undefined; reload: () => void } {
  const { data, reload } = useAsync(() => call<AppStatus>('app:status'), [])
  useEffect(() => {
    const off = window.cct.on('jobs:update', (payload) => {
      const j = payload as Job
      if (j.status === 'selesai' || j.status === 'dibatalkan') reload()
    })
    return off
  }, [reload])
  return { status: data, reload }
}

/** Simpan state di localStorage (preferensi UI ringan). */
export function usePersistentState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`cct:${key}`)
      if (!raw) return initial
      const parsed = JSON.parse(raw) as T
      if (initial && typeof initial === 'object' && !Array.isArray(initial) && parsed && typeof parsed === 'object') return { ...(initial as object), ...(parsed as object) } as T
      return parsed
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (v: T | ((p: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v
        try {
          localStorage.setItem(`cct:${key}`, JSON.stringify(next))
        } catch {
          /* abaikan */
        }
        return next
      })
    },
    [key]
  )
  return [value, set]
}
