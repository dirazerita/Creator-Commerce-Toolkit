// State proyek katalog yang sedang dibuka + simpan otomatis (debounce) ke main process.
import { useCallback, useEffect, useRef, useState } from 'react'
import { call } from '@/lib/api'
import type { Product, SellerProject, SellerProjectData } from './model'

export type SaveState = 'tersimpan' | 'menunggu' | 'menyimpan' | 'gagal'

export interface SellerProjectApi {
  project: SellerProject | null
  saveState: SaveState
  saveError?: string
  /** Proyek terbaru (termasuk perubahan yang belum tersimpan), untuk dikirim ke handler. */
  latest: () => SellerProject | null
  open: (id: string) => Promise<void>
  close: () => Promise<void>
  /** Ganti proyek dengan hasil dari main process (tanpa simpan ulang). */
  replace: (p: SellerProject) => void
  update: (fn: (p: SellerProject) => SellerProject) => void
  updateData: (patch: Partial<SellerProjectData>) => void
  updateProduct: (id: string, patch: Partial<Product>) => void
  /** Jalankan operasi di main process dengan proyek terbaru, lalu pakai hasilnya. */
  run: <T extends { project: SellerProject } | SellerProject>(fn: (p: SellerProject) => Promise<T>) => Promise<T>
  flush: () => Promise<void>
}

export function useSellerProject(): SellerProjectApi {
  const [project, setProject] = useState<SellerProject | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('tersimpan')
  const [saveError, setSaveError] = useState<string>()
  const latestRef = useRef<SellerProject | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirty = useRef(false)

  const cancelTimer = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  const flush = useCallback(async () => {
    cancelTimer()
    const p = latestRef.current
    if (!p || !dirty.current) return
    dirty.current = false
    setSaveState('menyimpan')
    try {
      await call('seller:saveProject', p)
      if (!dirty.current) setSaveState('tersimpan')
      setSaveError(undefined)
    } catch (e) {
      dirty.current = true
      setSaveState('gagal')
      setSaveError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  const update = useCallback(
    (fn: (p: SellerProject) => SellerProject) => {
      const cur = latestRef.current
      if (!cur) return
      const next = fn(cur)
      latestRef.current = next
      setProject(next)
      dirty.current = true
      setSaveState('menunggu')
      cancelTimer()
      timer.current = setTimeout(() => void flush(), 700)
    },
    [flush]
  )

  const replace = useCallback((p: SellerProject) => {
    cancelTimer()
    dirty.current = false
    latestRef.current = p
    setProject(p)
    setSaveState('tersimpan')
  }, [])

  const open = useCallback(
    async (id: string) => {
      await flush()
      const p = await call<SellerProject>('seller:loadProject', id)
      replace(p)
    },
    [flush, replace]
  )

  const close = useCallback(async () => {
    await flush()
    latestRef.current = null
    setProject(null)
  }, [flush])

  const run = useCallback(
    async <T extends { project: SellerProject } | SellerProject>(fn: (p: SellerProject) => Promise<T>): Promise<T> => {
      const cur = latestRef.current
      if (!cur) throw new Error('Proyek belum dibuka.')
      cancelTimer()
      const res = await fn(cur)
      const next = 'project' in res && res.project && 'data' in res.project ? res.project : (res as SellerProject)
      replace(next)
      return res
    },
    [replace]
  )

  const updateData = useCallback((patch: Partial<SellerProjectData>) => update((p) => ({ ...p, data: { ...p.data, ...patch } })), [update])
  const updateProduct = useCallback(
    (id: string, patch: Partial<Product>) => update((p) => ({ ...p, data: { ...p.data, products: p.data.products.map((x) => (x.id === id ? { ...x, ...patch } : x)) } })),
    [update]
  )

  // Simpan sebelum jendela ditutup.
  useEffect(() => {
    const onUnload = () => void flush()
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [flush])

  return { project, saveState, saveError, latest: () => latestRef.current, open, close, replace, update, updateData, updateProduct, run, flush }
}
