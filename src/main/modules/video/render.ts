// Pipeline render Modul Batch Video. Tidak mengimpor electron agar bisa diuji di Node dengan FFmpeg sistem.
import fs from 'node:fs'
import path from 'node:path'
import type { ProbeInfo } from '@shared/types'
import { getPreset, type PlatformPreset } from '@shared/constants'
import { buildOverlayAss, type OverlayText, type SubtitleBurn } from '@shared/ass'
import { parseSrt, type Segment } from '@shared/subtitle'
import { formatDateCompact } from '@shared/template'
import { UserError } from '@shared/errors'
import { POSTING_CHECKLIST } from '@shared/templates-builtin'
import { copyFontsTo, makeTempDir, removeDir } from '../../core/runtime'
import { extractFrame, probe, runFfmpeg, verifyDecodable } from '../../core/ffmpeg'
import type { Product, ProbedVideo, VideoItemPayload, VideoJobOptions, VideoSettings } from './types'
import {
  baseNameNoExt,
  buildBaseChain,
  buildCaption,
  buildFilterGraph,
  computeTiming,
  encodeArgs,
  layoutText,
  logoPlacement,
  logoWidthPx,
  mapSegments,
  outputBaseName,
  pickHook,
  platformName,
  PRODUCT_VARS,
  templateVars,
  thumbnailTime,
  type Timing
} from './logic'

const EOL = process.platform === 'win32' ? '\r\n' : '\n'

// ---------------------------------------------------------------------------
// Impor & pemeriksaan video
// ---------------------------------------------------------------------------

/** Cari file SRT bernama sama dengan video (di folder SRT pilihan atau di samping video). */
export function findSrt(videoPath: string, srtFolder?: string): string | undefined {
  const base = baseNameNoExt(videoPath).toLowerCase()
  const dirs = srtFolder ? [srtFolder, path.dirname(videoPath)] : [path.dirname(videoPath)]
  for (const dir of dirs) {
    let entries: string[] = []
    try {
      entries = fs.readdirSync(dir)
    } catch {
      continue
    }
    const lower = entries.map((e) => ({ e, l: e.toLowerCase() }))
    const exact = lower.find((x) => x.l === `${base}.srt`)
    if (exact) return path.join(dir, exact.e)
    const lang = lower.find((x) => x.l.startsWith(`${base}.`) && x.l.endsWith('.srt') && x.l.length - base.length <= 12)
    if (lang) return path.join(dir, lang.e)
  }
  return undefined
}

/** Baca SRT, coba UTF-8 lalu Latin-1 (umum pada file lama dari Windows). */
export function readSrtFile(file: string): Segment[] {
  const buf = fs.readFileSync(file)
  let text = buf.toString('utf8')
  if (text.includes('\uFFFD')) text = buf.toString('latin1')
  return parseSrt(text)
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** Probe banyak video: durasi, resolusi, ukuran; tandai yang rusak (opsional uji decode singkat). */
export async function probeVideos(paths: string[], opts: { deep?: boolean; srtFolder?: string } = {}): Promise<ProbedVideo[]> {
  return mapLimit(paths, 4, async (p) => {
    const info: ProbedVideo = await probe(p)
    if (info.ok && opts.deep) {
      const err = await verifyDecodable(p, 1)
      if (err) {
        info.ok = false
        info.error = err
      }
    }
    info.srtPath = findSrt(p, opts.srtFolder)
    return info
  })
}

// ---------------------------------------------------------------------------
// Render satu video ke satu preset
// ---------------------------------------------------------------------------

export interface RenderVideoArgs {
  input: string
  probe: ProbeInfo
  preset: PlatformPreset
  settings: VideoSettings
  product?: Product
  index: number
  outputPath: string
  srtPath?: string
  /** Batasi durasi hasil (detik), dipakai pratinjau. */
  maxSeconds?: number
  fast?: boolean
  signal?: AbortSignal
  onProgress?: (p: number) => void
  onLog?: (msg: string) => void
}

export interface RenderVideoResult {
  output: string
  timing: Timing
  hook: string
  warnings: string[]
  assUsed: boolean
}

/** Susun dokumen ASS (hook, nama akun, subtitle) untuk satu video & preset. Mengembalikan null bila tidak ada teks. */
export function buildOverlayDoc(args: { settings: VideoSettings; preset: PlatformPreset; product?: Product; index: number; timing: Timing; segments?: Segment[] }): { ass: string; hook: string } | null {
  const { settings, preset, timing } = args
  const W = preset.width
  const H = preset.height
  const vars = templateVars(args.product, preset, { akun: settings.account.text })
  const overlays: OverlayText[] = []
  let hook = ''
  if (settings.hook.enabled) {
    hook = pickHook(settings.hook.template, args.index, vars)
    if (hook) {
      const l = layoutText(hook, settings.hook.style, W, H, preset.safe)
      const dur = Number(settings.hook.durationSec) || 0
      overlays.push({ text: l.text, style: l.style, start: 0, end: dur > 0 ? Math.min(dur, timing.outputDuration) : timing.outputDuration })
    }
  }
  if (settings.account.enabled && settings.account.text.trim()) {
    const l = layoutText(settings.account.text.trim(), settings.account.style, W, H, preset.safe)
    overlays.push({ text: l.text, style: l.style, start: 0, end: timing.outputDuration })
  }
  let subtitle: SubtitleBurn | undefined
  if (args.segments && args.segments.length) {
    const mapped = mapSegments(args.segments, timing)
    if (mapped.length) {
      let maxLines = 1
      const laid = mapped.map((s) => {
        const l = layoutText(s.text.replace(/\s*\n\s*/g, ' '), settings.subtitle.style, W, H, preset.safe)
        maxLines = Math.max(maxLines, Math.min(3, l.lines))
        return { ...s, text: l.text }
      })
      // Posisi dijaga di area aman memakai jumlah baris terbanyak.
      const style = layoutText(Array.from({ length: maxLines }, () => 'x').join('\n'), settings.subtitle.style, W, H, preset.safe).style
      subtitle = { mode: 'kalimat', style, segments: laid }
    }
  }
  if (!overlays.length && !subtitle) return null
  return { ass: buildOverlayAss({ width: W, height: H, duration: timing.outputDuration, overlays, subtitle }), hook }
}

export async function renderVideo(a: RenderVideoArgs): Promise<RenderVideoResult> {
  const { settings, preset } = a
  const warnings: string[] = []
  const timing = computeTiming(a.probe.duration, settings, a.maxSeconds)
  const W = preset.width
  const H = preset.height

  let segments: Segment[] | undefined
  if (settings.subtitle.enabled) {
    if (a.srtPath && fs.existsSync(a.srtPath)) {
      try {
        segments = readSrtFile(a.srtPath)
        if (!segments.length) warnings.push('File SRT kosong atau formatnya tidak dikenali, subtitle dilewati.')
      } catch {
        warnings.push('File SRT tidak bisa dibaca, subtitle dilewati.')
      }
    } else {
      warnings.push('SRT dengan nama yang sama tidak ditemukan, subtitle dilewati.')
    }
  }

  let logo: { path: string; width: number; height: number } | undefined
  if (settings.logo.enabled) {
    if (!settings.logo.path || !fs.existsSync(settings.logo.path)) throw new UserError('File logo tidak ditemukan. Pilih ulang logo di tab Tampilan.')
    const info = await probe(settings.logo.path)
    const lw = logoWidthPx(settings.logo.sizePercent, preset)
    const ratio = info.width > 0 && info.height > 0 ? info.height / info.width : 1
    logo = { path: settings.logo.path, width: lw, height: Math.round(lw * ratio) }
  }

  const work = makeTempDir('video')
  try {
    const doc = buildOverlayDoc({ settings, preset, product: a.product, index: a.index, timing, segments })
    let fontsDir: string | undefined
    if (doc) {
      fs.writeFileSync(path.join(work, 'overlay.ass'), doc.ass, 'utf8')
      fontsDir = copyFontsTo(work)
    }
    const args: string[] = ['-ss', String(timing.start), '-t', String(timing.sourceDuration), '-i', a.input]
    let nextInput = 1
    let logoIndex: number | undefined
    if (logo) {
      args.push('-i', logo.path)
      logoIndex = nextInput++
    }
    let silentIndex: number | undefined
    if (!a.probe.hasAudio) {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000')
      silentIndex = nextInput++
    }
    const pos = logo ? logoPlacement(settings.logo.position, preset, logo.width, logo.height) : undefined
    const graph = buildFilterGraph({
      width: W,
      height: H,
      crop: settings.crop,
      speed: timing.speed,
      sourceFps: a.probe.fps || 30,
      hasAudio: a.probe.hasAudio,
      loudnorm: settings.loudnorm,
      assFile: doc ? 'overlay.ass' : undefined,
      fontsDir,
      logo: logo && pos && logoIndex !== undefined ? { inputIndex: logoIndex, width: logo.width, opacity: settings.logo.opacity, x: pos.x, y: pos.y } : undefined,
      silentAudioIndex: silentIndex
    })
    args.push('-filter_complex', graph.filter, '-map', graph.videoMap, '-map', graph.audioMap)
    args.push(...encodeArgs(settings.quality, a.fast), '-t', String(timing.outputDuration), '-map_metadata', '-1', a.outputPath)
    fs.mkdirSync(path.dirname(a.outputPath), { recursive: true })
    await runFfmpeg(args, { cwd: work, duration: timing.outputDuration, onProgress: a.onProgress, signal: a.signal })
    const st = fs.statSync(a.outputPath)
    if (st.size < 1000) throw new Error('File hasil kosong.')
    return { output: a.outputPath, timing, hook: doc?.hook ?? '', warnings, assUsed: !!doc }
  } finally {
    removeDir(work)
  }
}

// ---------------------------------------------------------------------------
// Satu item pekerjaan: satu video sumber ke semua preset terpilih
// ---------------------------------------------------------------------------

/** Pesan nama file unik dengan membuat file kosong (aman bila beberapa video diproses bersamaan). */
function reserveName(dir: string, base: string, ext: string): string {
  fs.mkdirSync(dir, { recursive: true })
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? base : `${base}-${i}`
    const file = path.join(dir, `${name}${ext}`)
    try {
      fs.writeFileSync(file, '', { flag: 'wx' })
      return file
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error('Tidak bisa membuat nama file unik.')
}

function safeUnlink(p: string): void {
  try {
    fs.rmSync(p, { force: true })
  } catch {
    /* abaikan */
  }
}

export interface ItemContext {
  signal?: AbortSignal
  progress?: (p: number) => void
  log?: (msg: string) => void
}

export interface ItemResult {
  outputs: string[]
  warnings: string[]
}

export async function renderVideoItem(payload: VideoItemPayload, options: VideoJobOptions, outputRoot: string, ctx: ItemContext = {}): Promise<ItemResult> {
  const { settings } = options
  const log = ctx.log ?? (() => undefined)
  const info = await probe(payload.path)
  if (!info.ok) throw new UserError(info.error ?? 'Video tidak terbaca.')
  const presets = (settings.presets.length ? settings.presets : ['tiktok']).map((id) => getPreset(id))
  const srtPath = settings.subtitle.enabled ? findSrt(payload.path, settings.subtitle.srtFolder || undefined) : undefined
  const outputs: string[] = []
  const warnings: string[] = []
  const dateStamp = options.dateStamp || formatDateCompact()
  for (let i = 0; i < presets.length; i++) {
    const preset = presets[i]
    if (ctx.signal?.aborted) throw new Error('dibatalkan')
    const dir = path.join(outputRoot, preset.folder)
    const base = outputBaseName(settings.renamePattern, { dateStamp, product: payload.product, preset, index: payload.index, sourcePath: payload.path })
    const finalPath = reserveName(dir, base, '.mp4')
    const stem = finalPath.slice(0, -4)
    const partPath = `${stem}.part.mp4`
    try {
      const r = await renderVideo({
        input: payload.path,
        probe: info,
        preset,
        settings,
        product: payload.product,
        index: payload.index,
        outputPath: partPath,
        srtPath,
        signal: ctx.signal,
        onProgress: (p) => ctx.progress?.((i + p * 0.95) / presets.length)
      })
      fs.renameSync(partPath, finalPath)
      outputs.push(finalPath)
      for (const w of r.warnings) if (!warnings.includes(w)) warnings.push(w)
      if (r.hook) log(`${preset.folder}: hook "${r.hook.replace(/\n/g, ' ')}"`)

      const tt = thumbnailTime(settings.thumbnail.mode, settings.thumbnail.second, r.timing.outputDuration)
      if (tt !== null) {
        const jpg = `${stem}.jpg`
        try {
          await extractFrame(finalPath, tt, jpg)
          outputs.push(jpg)
        } catch {
          warnings.push('Thumbnail gagal dibuat.')
        }
      }

      if (settings.caption.enabled) {
        const vars = templateVars(payload.product, preset, { akun: settings.account.text })
        const cap = buildCaption(settings.caption, preset, vars)
        const missingProduct = cap.missing.filter((m) => PRODUCT_VARS.includes(m))
        if (!payload.product && missingProduct.length) warnings.push('Video belum dipasangkan dengan produk; variabel produk di caption kosong.')
        else if (cap.missing.length) warnings.push(`Variabel kosong di caption: ${cap.missing.join(', ')}.`)
        if (!cap.hasDisclosure) warnings.push(`Caption ${platformName(preset)} belum memuat pengungkapan affiliate.`)
        if (cap.overLimit) warnings.push(`Caption ${platformName(preset)} ${cap.length} karakter, melebihi batas ±${cap.limit}.`)
        const txt = `${stem}.txt`
        fs.writeFileSync(txt, cap.text.replace(/\r?\n/g, EOL) + EOL, 'utf8')
        outputs.push(txt)
      }
    } catch (err) {
      safeUnlink(partPath)
      safeUnlink(finalPath)
      throw err
    }
    ctx.progress?.((i + 1) / presets.length)
  }
  for (const w of warnings) log(`Peringatan: ${w}`)
  return { outputs, warnings }
}

/** Tulis checklist posting per platform di folder masing-masing preset. */
export function writeChecklists(outputRoot: string, presetIds: string[]): string[] {
  const written: string[] = []
  for (const id of presetIds) {
    const preset = getPreset(id)
    const items = POSTING_CHECKLIST[preset.id] ?? []
    const dir = path.join(outputRoot, preset.folder)
    fs.mkdirSync(dir, { recursive: true })
    const lines = [
      `CHECKLIST POSTING — ${preset.label}`,
      '',
      ...items.map((t) => `[ ] ${t}`),
      '[ ] Cek ulang harga & klaim produk sesuai halaman produk',
      '[ ] Pastikan Anda punya hak pakai video ini',
      '',
      `Batas caption ±${preset.captionLimit} karakter. File caption (.txt) dan thumbnail (.jpg) ada di samping tiap video.`,
      'Unggah manual melalui aplikasi resmi platform. Aplikasi ini tidak mengunggah otomatis.'
    ]
    const file = path.join(dir, 'CHECKLIST-POSTING.txt')
    fs.writeFileSync(file, lines.join(EOL) + EOL, 'utf8')
    written.push(file)
  }
  return written
}

// ---------------------------------------------------------------------------
// Pratinjau
// ---------------------------------------------------------------------------

let previewDir = ''

function getPreviewDir(): string {
  if (!previewDir || !fs.existsSync(previewDir)) previewDir = makeTempDir('video-preview')
  return previewDir
}

function cleanPreview(prefix: string, keep: string): void {
  const dir = getPreviewDir()
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f)
    if (f.startsWith(prefix) && full !== keep) safeUnlink(full)
  }
}

/** Ambil satu frame asli yang sudah di-crop/resize sesuai preset (setengah resolusi) untuk pratinjau ponsel. */
export async function extractPreviewFrame(req: { path: string; time: number; presetId: string; crop: VideoSettings['crop'] }): Promise<string> {
  const preset = getPreset(req.presetId)
  const info = await probe(req.path)
  if (!info.ok) throw new UserError(info.error ?? 'Video tidak terbaca.')
  const t = Math.min(Math.max(0, Number(req.time) || 0), Math.max(0, info.duration - 0.1))
  const out = path.join(getPreviewDir(), `frame-${Date.now()}.jpg`)
  await extractFrame(req.path, t, out, buildBaseChain(preset.width / 2, preset.height / 2, req.crop))
  cleanPreview('frame-', out)
  return out
}

/** Render beberapa detik pertama dengan filter lengkap ke folder sementara. */
export async function renderPreview(req: { path: string; presetId: string; settings: VideoSettings; product?: Product; index: number; seconds?: number }, signal?: AbortSignal): Promise<{ path: string; duration: number; hook: string; warnings: string[] }> {
  const preset = getPreset(req.presetId)
  const info = await probe(req.path)
  if (!info.ok) throw new UserError(info.error ?? 'Video tidak terbaca.')
  const out = path.join(getPreviewDir(), `preview-${Date.now()}.mp4`)
  const srtPath = req.settings.subtitle.enabled ? findSrt(req.path, req.settings.subtitle.srtFolder || undefined) : undefined
  const r = await renderVideo({
    input: req.path,
    probe: info,
    preset,
    settings: req.settings,
    product: req.product,
    index: req.index || 1,
    outputPath: out,
    srtPath,
    maxSeconds: Math.min(15, Math.max(2, req.seconds ?? 5)),
    fast: true,
    signal
  })
  cleanPreview('preview-', out)
  return { path: out, duration: r.timing.outputDuration, hook: r.hook, warnings: r.warnings }
}
