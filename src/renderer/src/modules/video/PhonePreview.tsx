// Pratinjau ponsel: frame asli (sudah di-crop sesuai preset) + overlay hook, logo, subtitle, nama akun, dan garis area aman.
// Tombol "Render pratinjau" merender beberapa detik pertama dengan filter FFmpeg sebenarnya.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Clapperboard, Loader2, Square, X } from 'lucide-react'
import { getPreset, type PlatformPreset } from '@shared/constants'
import type { TextStyle } from '@shared/ass'
import { parseSrt } from '@shared/subtitle'
import { Badge, Button, Segmented, Toggle, cx, useToast } from '@/components/ui'
import { call, mediaUrl } from '@/lib/api'
import { fontPx, layoutText, logoPlacement, logoWidthPx, pickHook, templateVars } from '../../../../main/modules/video/logic'
import { fileName, useDebounced, type Product, type ProbedVideo, type VideoSettings } from './common'

function rgba(hex: string, opacity: number): string {
  const h = hex.replace('#', '').padEnd(6, '0').slice(0, 6)
  const n = parseInt(h, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(1, Math.max(0, opacity))})`
}

/** Tiru tampilan teks ASS (kotak per baris / garis tepi) dalam CSS, diskalakan ke lebar pratinjau. */
function OverlayText({ text, style, preset, scale }: { text: string; style: TextStyle; preset: PlatformPreset; scale: number }) {
  const size = fontPx(style, preset.width) * scale
  const lines = text.split('\n')
  const pad = style.background === 'kotak' ? Math.max(4, size / scale * 0.22) * scale : 0
  const outline = style.background === 'garis' ? Math.max(2, (size / scale) * 0.08) * scale : 0
  const lineStyle: CSSProperties = {
    color: style.color,
    fontWeight: style.bold ? 700 : 400,
    textTransform: style.uppercase ? 'uppercase' : undefined,
    ...(style.background === 'kotak'
      ? { background: rgba(style.bgColor, style.bgOpacity), padding: `${pad * 0.5}px ${pad}px`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }
      : {}),
    ...(style.background === 'garis'
      ? { WebkitTextStroke: `${outline * 2}px ${rgba(style.bgColor, style.bgOpacity)}`, paintOrder: 'stroke fill', textShadow: `0 ${outline}px ${outline}px ${rgba(style.bgColor, style.bgOpacity * 0.8)}` }
      : {})
  }
  return (
    <div
      className="pointer-events-none absolute left-1/2 text-center"
      style={{ top: `${style.yPercent}%`, transform: 'translate(-50%, -50%)', fontFamily: 'Inter, sans-serif', fontSize: size, lineHeight: 1.3, whiteSpace: 'nowrap' }}
    >
      {lines.map((l, i) => (
        <div key={i}>
          <span style={lineStyle}>{l}</span>
        </div>
      ))}
    </div>
  )
}

export function PhonePreview({
  settings,
  video,
  info,
  product,
  index,
  presetId,
  onPresetChange,
  videoOptions,
  onVideoChange
}: {
  settings: VideoSettings
  video?: string
  info?: ProbedVideo
  product?: Product
  index: number
  presetId: string
  onPresetChange: (id: string) => void
  videoOptions: { path: string; label: string }[]
  onVideoChange: (path: string) => void
}) {
  const toast = useToast()
  const preset = getPreset(presetId)
  const [time, setTime] = useState(1)
  const [frame, setFrame] = useState('')
  const [frameErr, setFrameErr] = useState('')
  const [loadingFrame, setLoadingFrame] = useState(false)
  const [guides, setGuides] = useState(true)
  const [logoRatio, setLogoRatio] = useState(0.4)
  const [srtSample, setSrtSample] = useState('')
  const [rendering, setRendering] = useState(false)
  const [rendered, setRendered] = useState<{ path: string; warnings: string[] } | null>(null)

  const boxW = preset.width < preset.height ? 270 : preset.width === preset.height ? 320 : 380
  const scale = boxW / preset.width
  const boxH = Math.round(preset.height * scale)

  const req = useDebounced(JSON.stringify({ path: video, presetId, crop: settings.crop, time }), 350)
  useEffect(() => {
    const r = JSON.parse(req) as { path?: string; presetId: string; crop: VideoSettings['crop']; time: number }
    if (!r.path || (info && !info.ok)) {
      setFrame('')
      return
    }
    let alive = true
    setLoadingFrame(true)
    call<string>('video:previewFrame', r)
      .then((p) => {
        if (!alive) return
        setFrame(p)
        setFrameErr('')
      })
      .catch((e: Error) => alive && setFrameErr(e.message))
      .finally(() => alive && setLoadingFrame(false))
    return () => {
      alive = false
    }
  }, [req, info])

  useEffect(() => {
    setRendered(null)
  }, [video, presetId])

  useEffect(() => {
    setSrtSample('')
    if (!settings.subtitle.enabled || !info?.srtPath) return
    let alive = true
    call<string>('app:readTextFile', info.srtPath)
      .then((t) => {
        const segs = parseSrt(t)
        const s = segs.find((x) => x.end > time) ?? segs[0]
        if (alive && s) setSrtSample(s.text.replace(/\s*\n\s*/g, ' '))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [info?.srtPath, settings.subtitle.enabled, time])

  const vars = useMemo(() => templateVars(product, preset, { akun: settings.account.text }), [product, preset, settings.account.text])
  const hook = settings.hook.enabled ? pickHook(settings.hook.template, index, vars) : ''
  const hookLayout = hook ? layoutText(hook, settings.hook.style, preset.width, preset.height, preset.safe) : null
  const accountLayout = settings.account.enabled && settings.account.text.trim() ? layoutText(settings.account.text.trim(), settings.account.style, preset.width, preset.height, preset.safe) : null
  const subText = settings.subtitle.enabled ? srtSample || 'Contoh subtitle tampil di sini' : ''
  const subLayout = subText ? layoutText(subText, settings.subtitle.style, preset.width, preset.height, preset.safe) : null

  const logoW = logoWidthPx(settings.logo.sizePercent, preset)
  const logoH = Math.round(logoW * logoRatio)
  const logoPos = logoPlacement(settings.logo.position, preset, logoW, logoH)
  const showLogo = settings.logo.enabled && !!settings.logo.path

  const renderNow = async () => {
    if (!video) return
    setRendering(true)
    try {
      const r = await call<{ path: string; duration: number; hook: string; warnings: string[] }>('video:renderPreview', { path: video, presetId, settings, product, index, seconds: 5 })
      setRendered({ path: r.path, warnings: r.warnings })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/dibatalkan/i.test(msg)) toast.error(msg)
    } finally {
      setRendering(false)
    }
  }

  const s = preset.safe
  const shade = 'absolute bg-slate-950/35 pointer-events-none'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select value={video ?? ''} onChange={(e) => onVideoChange(e.target.value)} className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs">
          {videoOptions.length === 0 && <option value="">Belum ada video</option>}
          {videoOptions.map((o) => (
            <option key={o.path} value={o.path}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {settings.presets.length > 1 && (
        <Segmented
          size="sm"
          value={presetId}
          onChange={onPresetChange}
          options={settings.presets.map((id) => ({ value: id, label: getPreset(id).label.replace(/\s*\d+:\d+$/, '') }))}
        />
      )}
      <div className="flex justify-center">
        <div className={cx('relative overflow-hidden bg-slate-900 shadow-xl ring-1 ring-slate-900/10', preset.height > preset.width ? 'rounded-[28px] border-[7px] border-slate-900' : 'rounded-xl border-4 border-slate-900')} style={{ width: boxW + (preset.height > preset.width ? 14 : 8), height: boxH + (preset.height > preset.width ? 14 : 8) }}>
          <div className="relative overflow-hidden" style={{ width: boxW, height: boxH }}>
            {frame ? <img src={mediaUrl(frame)} alt="Frame video" className="absolute inset-0 h-full w-full object-cover" draggable={false} /> : <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-slate-400">{frameErr || (video ? 'Memuat frame…' : 'Tambahkan video untuk melihat pratinjau')}</div>}
            {loadingFrame && <Loader2 className="absolute right-2 top-2 h-4 w-4 animate-spin text-white/80" />}
            {showLogo && (
              <img
                src={mediaUrl(settings.logo.path)}
                alt="Logo"
                onLoad={(e) => {
                  const im = e.currentTarget
                  if (im.naturalWidth > 0) setLogoRatio(im.naturalHeight / im.naturalWidth)
                }}
                className="pointer-events-none absolute"
                style={{ left: `${(logoPos.x / preset.width) * 100}%`, top: `${(logoPos.y / preset.height) * 100}%`, width: `${(logoW / preset.width) * 100}%`, opacity: settings.logo.opacity }}
                draggable={false}
              />
            )}
            {hookLayout && <OverlayText text={hookLayout.text} style={hookLayout.style} preset={preset} scale={scale} />}
            {accountLayout && <OverlayText text={accountLayout.text} style={accountLayout.style} preset={preset} scale={scale} />}
            {subLayout && <OverlayText text={subLayout.text} style={subLayout.style} preset={preset} scale={scale} />}
            {guides && (
              <>
                <div className={shade} style={{ left: 0, right: 0, top: 0, height: `${s.top * 100}%` }} />
                <div className={shade} style={{ left: 0, right: 0, bottom: 0, height: `${s.bottom * 100}%` }} />
                <div className={shade} style={{ left: 0, top: `${s.top * 100}%`, bottom: `${s.bottom * 100}%`, width: `${s.left * 100}%` }} />
                <div className={shade} style={{ right: 0, top: `${s.top * 100}%`, bottom: `${s.bottom * 100}%`, width: `${s.right * 100}%` }} />
                <div className="pointer-events-none absolute border border-dashed border-emerald-300/90" style={{ left: `${s.left * 100}%`, right: `${s.right * 100}%`, top: `${s.top * 100}%`, bottom: `${s.bottom * 100}%` }} />
              </>
            )}
            {rendered && (
              <div className="absolute inset-0 bg-black">
                <video key={rendered.path} src={mediaUrl(rendered.path)} className="h-full w-full object-contain" autoPlay loop controls playsInline />
                <button type="button" title="Tutup pratinjau video" onClick={() => setRendered(null)} className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white hover:bg-black/80">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            {rendering && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-xs font-semibold text-white">
                <Loader2 className="h-6 w-6 animate-spin" /> Merender pratinjau…
              </div>
            )}
          </div>
        </div>
      </div>
      {info?.ok && (
        <label className="block text-xs text-slate-500">
          <span className="flex justify-between">
            <span>Posisi frame</span>
            <span className="font-mono">{time.toFixed(1)} dtk</span>
          </span>
          <input type="range" min={0} max={Math.max(0.1, info.duration - 0.1)} step={0.1} value={Math.min(time, info.duration)} onChange={(e) => setTime(Number(e.target.value))} className="w-full accent-brand-600" />
        </label>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Toggle checked={guides} onChange={setGuides} label={<span className="text-xs">Garis area aman</span>} />
        {rendering ? (
          <Button size="sm" variant="danger" icon={<Square className="h-3.5 w-3.5" />} onClick={() => void call('video:cancelPreview')}>
            Batalkan
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon={<Clapperboard className="h-3.5 w-3.5" />} disabled={!video || (info && !info.ok)} onClick={renderNow}>
            Render pratinjau 5 detik
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        <Badge>{preset.label}</Badge>
        <Badge>
          {preset.width}×{preset.height}
        </Badge>
        {product ? <Badge tone="brand">{product.nama}</Badge> : <Badge tone="amber">Tanpa produk</Badge>}
        {settings.subtitle.enabled && !info?.srtPath && <Badge tone="amber">SRT tidak ditemukan</Badge>}
      </div>
      {rendered?.warnings.map((w) => (
        <p key={w} className="text-xs text-amber-700">
          {w}
        </p>
      ))}
      <p className="text-[11px] leading-snug text-slate-400">
        Area gelap = bagian yang biasa tertutup tombol/teks aplikasi {preset.label.replace(/\s*\d+:\d+$/, '')}. Teks & logo otomatis dijaga di dalam garis hijau. {video ? `Video: ${fileName(video)}` : ''}
      </p>
    </div>
  )
}
