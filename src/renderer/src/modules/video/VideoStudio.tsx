// Modul 1 — Batch Video Affiliate Studio: satu folder video affiliate menjadi konten siap posting untuk banyak platform.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import { VIDEO_EXTENSIONS } from '@shared/constants'
import { Badge, PageHeader, Spinner, Tabs, useToast } from '@/components/ui'
import { call, usePersistentState } from '@/lib/api'
import { VideoListTab } from './VideoListTab'
import { ProductsTab } from './ProductsTab'
import { AppearanceTab } from './AppearanceTab'
import { ProcessTab } from './ProcessTab'
import { PhonePreview } from './PhonePreview'
import { fileName, probeCache, useVideoSettings, type Product, type ProbedVideo, type VideoEntry } from './common'

type TabId = 'video' | 'produk' | 'tampilan' | 'proses'

export default function VideoStudio() {
  const toast = useToast()
  const { settings, update } = useVideoSettings()
  const [tab, setTab] = usePersistentState<TabId>('video:tab', 'video')
  const [entries, setEntriesRaw] = usePersistentState<VideoEntry[]>('video:list', [])
  const [products, setProducts] = usePersistentState<Product[]>('video:products', [])
  const [outputDir, setOutputDir] = usePersistentState<string>('video:outputDir', '')
  const [jobId, setJobId] = usePersistentState<string | null>('video:lastJob', null)
  const [infos, setInfos] = useState<Record<string, ProbedVideo>>(() => Object.fromEntries(probeCache))
  const [checking, setChecking] = useState(0)
  const [defaultOutputDir, setDefaultOutputDir] = useState('')
  const [previewPath, setPreviewPath] = useState('')
  const [previewPreset, setPreviewPreset] = useState('')
  const srtFolderRef = useRef<string>('')

  const setEntries = useCallback((fn: (prev: VideoEntry[]) => VideoEntry[]) => setEntriesRaw((prev) => fn(prev)), [setEntriesRaw])

  useEffect(() => {
    call<string>('video:defaultOutputDir').then(setDefaultOutputDir).catch(() => undefined)
  }, [])

  const probePaths = useCallback(
    async (paths: string[], deep: boolean) => {
      if (!paths.length) return
      setChecking((c) => c + paths.length)
      for (let i = 0; i < paths.length; i += 12) {
        const chunk = paths.slice(i, i + 12)
        try {
          const res = await call<ProbedVideo[]>('video:probe', chunk, { deep, srtFolder: srtFolderRef.current || undefined })
          for (const r of res) probeCache.set(r.path, r)
          setInfos((prev) => {
            const next = { ...prev }
            for (const r of res) next[r.path] = r
            return next
          })
          const bad = new Set(res.filter((r) => !r.ok).map((r) => r.path))
          if (bad.size) setEntries((prev) => prev.map((e) => (bad.has(e.path) ? { ...e, selected: false } : e)))
        } catch (e) {
          toast.error(e instanceof Error ? e.message : String(e))
        } finally {
          setChecking((c) => Math.max(0, c - chunk.length))
        }
      }
    },
    [setEntries, toast]
  )

  // Saat halaman dibuka ulang: periksa lagi video dari daftar tersimpan yang belum ada di cache sesi.
  const initialEntries = useRef(entries)
  useEffect(() => {
    if (!settings) return
    srtFolderRef.current = settings.subtitle.srtFolder
    void probePaths(
      initialEntries.current.map((e) => e.path).filter((p) => !probeCache.has(p)),
      false
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!settings])

  // Folder SRT berubah: cari ulang SRT untuk semua video.
  const srtFolder = settings?.subtitle.srtFolder ?? ''
  useEffect(() => {
    if (!settings || srtFolderRef.current === srtFolder) return
    srtFolderRef.current = srtFolder
    const paths = entries.map((e) => e.path)
    if (!paths.length) return
    call<Record<string, string | null>>('video:findSrt', paths, srtFolder)
      .then((map) => {
        setInfos((prev) => {
          const next = { ...prev }
          for (const [p, srt] of Object.entries(map)) {
            if (!next[p]) continue
            next[p] = { ...next[p], srtPath: srt ?? undefined }
            probeCache.set(p, next[p])
          }
          return next
        })
      })
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srtFolder])

  const addPaths = useCallback(
    async (paths: string[]) => {
      try {
        const files = await call<string[]>('app:listFiles', paths, VIDEO_EXTENSIONS, true)
        if (!files.length) {
          toast.error('Tidak ada video MP4, MOV, MKV, atau WEBM di pilihan tersebut.')
          return
        }
        const existing = new Set(entries.map((e) => e.path))
        const fresh = files.filter((f) => !existing.has(f)).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
        if (!fresh.length) {
          toast.info('Semua video tersebut sudah ada di daftar.')
          return
        }
        setEntries((prev) => [...prev, ...fresh.map((path) => ({ path, selected: true }))])
        toast.success(`${fresh.length} video ditambahkan. Memeriksa file…`)
        await probePaths(fresh, true)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e))
      }
    },
    [entries, probePaths, setEntries, toast]
  )

  const browseFiles = () =>
    call<string[]>('dialog:openFiles', { title: 'Pilih video affiliate', multi: true, filters: [{ name: 'Video', extensions: VIDEO_EXTENSIONS.map((e) => e.slice(1)) }] })
      .then((p) => (p.length ? addPaths(p) : undefined))
      .catch((e: Error) => toast.error(e.message))
  const browseFolder = () =>
    call<string[]>('dialog:openFiles', { title: 'Pilih folder video (subfolder ikut dibaca)', directory: true, multi: true })
      .then((p) => (p.length ? addPaths(p) : undefined))
      .catch((e: Error) => toast.error(e.message))

  const selectedOk = useMemo(() => entries.filter((e) => e.selected && infos[e.path]?.ok), [entries, infos])
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  if (!settings) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Spinner /> Memuat pengaturan modul…
      </div>
    )
  }

  const previewCandidates = entries.filter((e) => infos[e.path]?.ok)
  const previewEntry = previewCandidates.find((e) => e.path === previewPath) ?? selectedOk[0] ?? previewCandidates[0]
  const previewIndex = previewEntry ? Math.max(1, selectedOk.findIndex((e) => e.path === previewEntry.path) + 1) : 1
  const presetForPreview = settings.presets.includes(previewPreset) ? previewPreset : settings.presets[0]
  const srtFound = selectedOk.filter((e) => infos[e.path]?.srtPath).length
  const noProduct = selectedOk.filter((e) => !e.productId || !productById.has(e.productId)).length

  const preview = (
    <PhonePreview
      settings={settings}
      video={previewEntry?.path}
      info={previewEntry ? infos[previewEntry.path] : undefined}
      product={previewEntry?.productId ? productById.get(previewEntry.productId) : undefined}
      index={previewIndex}
      presetId={presetForPreview}
      onPresetChange={setPreviewPreset}
      videoOptions={previewCandidates.map((e) => {
        const i = selectedOk.indexOf(e)
        return { path: e.path, label: i >= 0 ? `${i + 1}. ${fileName(e.path)}` : `(tidak dipilih) ${fileName(e.path)}` }
      })}
      onVideoChange={setPreviewPath}
    />
  )

  return (
    <div>
      <PageHeader
        icon={<Clapperboard className="h-5 w-5" />}
        title="Batch Video Affiliate Studio"
        description="Olah banyak video affiliate sekaligus: crop ke 9:16, hook, logo, subtitle, kompres, thumbnail, dan caption siap posting untuk TikTok, Shopee Video, Reels, dan Shorts."
      />
      <Tabs<TabId>
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'video', label: '1. Video', badge: entries.length ? <Badge tone={selectedOk.length ? 'brand' : 'slate'}>{selectedOk.length}</Badge> : undefined },
          { value: 'produk', label: '2. Produk & Caption', badge: noProduct && products.length ? <Badge tone="amber">{noProduct}</Badge> : undefined },
          { value: 'tampilan', label: '3. Tampilan' },
          { value: 'proses', label: '4. Proses' }
        ]}
      />
      {tab === 'video' && (
        <VideoListTab
          entries={entries}
          infos={infos}
          checking={checking}
          onAddPaths={(p) => void addPaths(p)}
          onBrowseFiles={() => void browseFiles()}
          onBrowseFolder={() => void browseFolder()}
          setEntries={setEntries}
          onPreview={(p) => {
            setPreviewPath(p)
            setTab('tampilan')
          }}
        />
      )}
      {tab === 'produk' && <ProductsTab entries={entries} infos={infos} products={products} setProducts={setProducts} setEntries={setEntries} settings={settings} update={update} />}
      {tab === 'tampilan' && (
        <AppearanceTab
          settings={settings}
          update={update}
          srtFound={srtFound}
          srtTotal={selectedOk.length}
          sampleProduct={previewEntry?.productId ? productById.get(previewEntry.productId) : undefined}
          preview={preview}
        />
      )}
      {tab === 'proses' && (
        <ProcessTab
          entries={entries}
          infos={infos}
          products={products}
          settings={settings}
          outputDir={outputDir}
          setOutputDir={setOutputDir}
          defaultOutputDir={defaultOutputDir}
          jobId={jobId}
          setJobId={setJobId}
          goTo={setTab}
        />
      )}
    </div>
  )
}
