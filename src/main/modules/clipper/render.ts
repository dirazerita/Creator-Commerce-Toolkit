// Ekspor satu klip 9:16: potong (opsional buang jeda), crop tengah/latar blur, judul, logo, subtitle burn,
// plus SRT, thumbnail, dan caption .txt. Tidak mengimpor electron agar bisa diuji di Node biasa.
import fs from 'node:fs'
import path from 'node:path'
import type { ProbeInfo } from '@shared/types'
import { QUALITY_PRESETS } from '@shared/constants'
import { assTime, buildOverlayAss, type OverlayText, type SubtitleBurn } from '@shared/ass'
import { toSrt, type Segment, type TimeRange } from '@shared/subtitle'
import { normalizeHashtags, renderTemplate, formatDateId } from '@shared/template'
import { UserError } from '@shared/errors'
import { detectSilence, extractFrame, runFfmpeg } from '../../core/ffmpeg'
import { copyFontsTo, makeTempDir, removeDir } from '../../core/runtime'
import { clipSentenceSegments, clipWords, computeKeepRanges, keepDuration, type Clip, type ClipExportOptions, type SilenceRange } from './shared'

export const OUT_W = 1080
export const OUT_H = 1920

export interface ClipRenderInput {
  source: string
  probe: Pick<ProbeInfo, 'width' | 'height' | 'duration' | 'hasAudio'>
  clip: Pick<Clip, 'start' | 'end' | 'title' | 'removeSilence'>
  segments: Segment[]
  /** Jeda tersimpan (waktu sumber). Bila kosong & removeSilence aktif, jeda dideteksi khusus rentang klip. */
  silences?: SilenceRange[]
  options: ClipExportOptions
  outDir: string
  /** Nama dasar file hasil tanpa ekstensi. */
  baseName: string
  signal?: AbortSignal
  onProgress?: (p: number) => void
  onLog?: (m: string) => void
}

export interface ClipRenderPlan {
  keep: TimeRange[]
  duration: number
  ass: string
  sentences: Segment[]
}

function logoOverlayXY(pos: ClipExportOptions['logoPosition']): string {
  const m = Math.round(OUT_W * 0.045)
  const top = Math.round(OUT_H * 0.06)
  const bottom = Math.round(OUT_H * 0.1)
  switch (pos) {
    case 'kiri-atas':
      return `x=${m}:y=${top}`
    case 'kiri-bawah':
      return `x=${m}:y=H-h-${bottom}`
    case 'kanan-bawah':
      return `x=W-w-${m}:y=H-h-${bottom}`
    default:
      return `x=W-w-${m}:y=${top}`
  }
}

/** Rencana klip: rentang yang dipertahankan, durasi hasil, dokumen ASS, dan segmen SRT (waktu klip). */
export function planClip(clip: ClipRenderInput['clip'], segments: Segment[], silences: SilenceRange[], options: ClipExportOptions): ClipRenderPlan {
  const range = { start: clip.start, end: clip.end }
  const keep = clip.removeSilence ? computeKeepRanges(range, silences, { minGap: options.silenceMinGap, pad: options.silencePad }) : [range]
  const duration = keepDuration(keep)
  const sentences = clipSentenceSegments(segments, range, keep)
  const overlays: OverlayText[] = []
  if (options.showTitle && clip.title.trim()) {
    overlays.push({ text: clip.title.trim(), style: options.titleStyle, start: 0, end: options.titleSeconds > 0 ? Math.min(duration, options.titleSeconds) : duration })
  }
  let subtitle: SubtitleBurn | undefined
  if (options.burnSubtitle) {
    subtitle =
      options.subtitleMode === 'kata'
        ? { mode: 'kata', style: options.subStyle, words: clipWords(segments, range, keep) }
        : { mode: 'kalimat', style: options.subStyle, segments: sentences }
  }
  const ass = buildOverlayAss({ width: OUT_W, height: OUT_H, duration, overlays, subtitle })
  return { keep, duration, ass, sentences }
}

/**
 * Bangun filter_complex. Input 0 = video sumber yang sudah di-seek ke awal klip (waktu 0 = clip.start),
 * input 1 (opsional) = logo.
 */
export function buildFilterGraph(o: { keepRel: TimeRange[]; hasAudio: boolean; layout: ClipExportOptions['layout']; hasLogo: boolean; logoSizePct: number; logoPosition: ClipExportOptions['logoPosition']; assFile?: string; fontsDir?: string }): { graph: string; vOut: string; aOut: string | null } {
  const f: string[] = []
  const n = o.keepRel.length
  let v = '[0:v]'
  let a: string | null = o.hasAudio ? '[0:a]' : null
  if (n > 1) {
    f.push(`[0:v]split=${n}${o.keepRel.map((_, i) => `[vs${i}]`).join('')}`)
    if (a) f.push(`[0:a]asplit=${n}${o.keepRel.map((_, i) => `[as${i}]`).join('')}`)
    o.keepRel.forEach((k, i) => {
      f.push(`[vs${i}]trim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`)
      if (a) f.push(`[as${i}]atrim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`)
    })
    const pads = o.keepRel.map((_, i) => (a ? `[v${i}][a${i}]` : `[v${i}]`)).join('')
    f.push(`${pads}concat=n=${n}:v=1:a=${a ? 1 : 0}${a ? '[vc][ac]' : '[vc]'}`)
    v = '[vc]'
    if (a) a = '[ac]'
  } else {
    const k = o.keepRel[0]
    f.push(`[0:v]trim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},setpts=PTS-STARTPTS[vc]`)
    v = '[vc]'
    if (a) {
      f.push(`[0:a]atrim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},asetpts=PTS-STARTPTS[ac]`)
      a = '[ac]'
    }
  }
  if (o.layout === 'blur') {
    f.push(`${v}split=2[bgsrc][fgsrc]`)
    // Blur di resolusi kecil agar cepat, lalu diperbesar.
    f.push(`[bgsrc]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=12:2,eq=brightness=-0.06:saturation=1.1,scale=${OUT_W}:${OUT_H},setsar=1[bg]`)
    f.push(`[fgsrc]scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=decrease,setsar=1[fg]`)
    f.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[lay]`)
  } else {
    f.push(`${v}scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},setsar=1,format=yuv420p[lay]`)
  }
  let cur = '[lay]'
  if (o.hasLogo) {
    const lw = Math.max(40, Math.round((OUT_W * Math.min(40, Math.max(5, o.logoSizePct))) / 100))
    f.push(`[1:v]scale=${lw}:-1,format=rgba[logo]`)
    f.push(`${cur}[logo]overlay=${logoOverlayXY(o.logoPosition)}:format=auto[lg]`)
    cur = '[lg]'
  }
  if (o.assFile) {
    f.push(`${cur}subtitles=${o.assFile}${o.fontsDir ? `:fontsdir=${o.fontsDir}` : ''}[sub]`)
    cur = '[sub]'
  }
  f.push(`${cur}format=yuv420p[vout]`)
  return { graph: f.join(';'), vOut: '[vout]', aOut: a }
}

export function captionText(options: ClipExportOptions, title: string, transcriptText: string): string {
  const vars = { judul_klip: title, akun: options.account, tanggal: formatDateId(), platform: 'Shorts/Reels/TikTok', transkrip: transcriptText }
  const caption = renderTemplate(options.captionTemplate || '{judul_klip}', vars).text
  const tags = normalizeHashtags(renderTemplate(options.hashtagTemplate || '', vars).text)
  return [caption, tags.join(' ')].filter((s) => s.trim()).join('\n\n') + '\n'
}

/** Ekspor satu klip. Mengembalikan daftar file hasil (mp4 pertama). */
export async function exportClip(input: ClipRenderInput): Promise<string[]> {
  const { clip, options, probe } = input
  if (!(clip.end - clip.start > 0.2)) throw new UserError('Waktu akhir klip harus setelah waktu mulai.')
  if (probe.duration && clip.start >= probe.duration) throw new UserError('Waktu mulai klip melebihi durasi video.')
  const end = probe.duration ? Math.min(clip.end, probe.duration) : clip.end
  const c = { ...clip, end }
  if (!fs.existsSync(input.source)) throw new UserError('Video sumber tidak ditemukan. Mungkin sudah dipindah atau dihapus.')
  const hasLogo = !!options.logoPath && fs.existsSync(options.logoPath)
  if (options.logoPath && !hasLogo) input.onLog?.('Logo tidak ditemukan, ekspor dilanjutkan tanpa logo.')
  fs.mkdirSync(input.outDir, { recursive: true })

  let silences = input.silences ?? []
  if (c.removeSilence && probe.hasAudio && silences.filter((s) => s.end > c.start && s.start < c.end).length === 0 && !input.silences?.length) {
    input.onLog?.('Mendeteksi jeda di rentang klip…')
    silences = await detectSilence(input.source, { start: c.start, duration: c.end - c.start, minDuration: Math.max(0.3, options.silenceMinGap), signal: input.signal })
  }
  if (!probe.hasAudio) c.removeSilence = false

  const plan = planClip(c, input.segments, silences, options)
  const work = makeTempDir('clip')
  const outputs: string[] = []
  try {
    const hasAss = options.burnSubtitle || (options.showTitle && !!c.title.trim())
    if (hasAss) {
      fs.writeFileSync(path.join(work, 'clip.ass'), plan.ass, 'utf8')
      copyFontsTo(work)
    }
    // Input di-seek ke sedikit sebelum awal klip agar trim akurat; rentang dihitung relatif terhadap titik seek.
    const seekAt = Math.max(0, c.start - 0.5)
    const keepRel = plan.keep.map((k) => ({ start: k.start - seekAt, end: k.end - seekAt }))
    const g = buildFilterGraph({ keepRel, hasAudio: probe.hasAudio, layout: options.layout, hasLogo, logoSizePct: options.logoSizePct, logoPosition: options.logoPosition, assFile: hasAss ? 'clip.ass' : undefined, fontsDir: hasAss ? 'fonts' : undefined })
    const q = QUALITY_PRESETS[options.quality] ?? QUALITY_PRESETS.seimbang
    const outMp4 = path.join(input.outDir, `${input.baseName}.mp4`)
    const args = ['-ss', seekAt.toFixed(3), '-t', (c.end - seekAt + 0.1).toFixed(3), '-i', input.source]
    if (hasLogo) args.push('-loop', '1', '-i', options.logoPath)
    args.push('-filter_complex', g.graph, '-map', g.vOut)
    if (g.aOut) args.push('-map', g.aOut)
    args.push('-c:v', 'libx264', '-preset', q.preset, '-crf', String(q.crf), '-maxrate', `${q.maxrateK}k`, '-bufsize', `${q.maxrateK * 2}k`, '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', '30')
    if (g.aOut) args.push('-c:a', 'aac', '-b:a', `${q.audioKbps}k`, '-ar', '48000', '-ac', '2')
    args.push('-t', plan.duration.toFixed(3), '-movflags', '+faststart', '-shortest', outMp4)
    input.onLog?.(`Render ${plan.keep.length} potongan, durasi ${plan.duration.toFixed(1)} detik.`)
    await runFfmpeg(args, { cwd: work, duration: plan.duration, signal: input.signal, onProgress: (p) => input.onProgress?.(p * 0.92) })
    outputs.push(outMp4)

    if (options.exportSrt && plan.sentences.length) {
      const srt = path.join(input.outDir, `${input.baseName}.srt`)
      fs.writeFileSync(srt, toSrt(plan.sentences), 'utf8')
      outputs.push(srt)
    }
    if (options.thumbnail) {
      const jpg = path.join(input.outDir, `${input.baseName}.jpg`)
      const t = Math.min(Math.max(0.5, plan.duration * 0.3), Math.max(0, plan.duration - 0.2))
      await extractFrame(outMp4, t, jpg, undefined, work)
      outputs.push(jpg)
    }
    input.onProgress?.(0.97)
    if (options.captionFile) {
      const txt = path.join(input.outDir, `${input.baseName}.txt`)
      const transcript = plan.sentences.map((s) => s.text).join(' ')
      fs.writeFileSync(txt, captionText(options, c.title, transcript), 'utf8')
      outputs.push(txt)
    }
    input.onProgress?.(1)
    return outputs
  } catch (err) {
    // Hapus mp4 setengah jadi.
    for (const o of outputs.length ? [] : [path.join(input.outDir, `${input.baseName}.mp4`)]) {
      try {
        fs.rmSync(o, { force: true })
      } catch {
        /* abaikan */
      }
    }
    throw err
  } finally {
    removeDir(work)
  }
}

/** Pratinjau satu frame klip dengan gaya ekspor (judul, subtitle, logo) pada waktu relatif `at` detik. */
export async function renderPreviewFrame(input: Omit<ClipRenderInput, 'outDir' | 'baseName' | 'onProgress'> & { at: number; outFile: string }): Promise<string> {
  const { clip, options } = input
  const plan = planClip(clip, input.segments, input.silences ?? [], options)
  const at = Math.min(Math.max(0, input.at), Math.max(0, plan.duration - 0.05))
  // Waktu sumber untuk waktu klip `at`.
  let acc = 0
  let srcT = plan.keep[0].start
  for (const k of plan.keep) {
    const d = k.end - k.start
    if (at <= acc + d) {
      srcT = k.start + (at - acc)
      break
    }
    acc += d
    srcT = k.end
  }
  const work = makeTempDir('prev')
  try {
    const hasLogo = !!options.logoPath && fs.existsSync(options.logoPath)
    // ASS digeser agar waktu `at` jatuh di frame pertama.
    const shifted = plan.ass.replace(/^Dialogue: 0,([^,]+),([^,]+),/gm, (_m, a: string, b: string) => {
      const s = assToSec(a) - at
      const e = assToSec(b) - at
      return `Dialogue: 0,${assTime(Math.max(0, s))},${assTime(Math.max(0, e))},`
    })
    fs.writeFileSync(path.join(work, 'clip.ass'), shifted, 'utf8')
    copyFontsTo(work)
    const g = buildFilterGraph({ keepRel: [{ start: 0, end: 0.5 }], hasAudio: false, layout: options.layout, hasLogo, logoSizePct: options.logoSizePct, logoPosition: options.logoPosition, assFile: 'clip.ass', fontsDir: 'fonts' })
    const args = ['-ss', srcT.toFixed(3), '-t', '0.6', '-i', input.source]
    if (hasLogo) args.push('-loop', '1', '-i', options.logoPath)
    args.push('-filter_complex', g.graph, '-map', g.vOut, '-frames:v', '1', '-q:v', '3', input.outFile)
    await runFfmpeg(args, { cwd: work, signal: input.signal })
    return input.outFile
  } finally {
    removeDir(work)
  }
}

function assToSec(t: string): number {
  const m = t.match(/(\d+):(\d+):(\d+)\.(\d+)/)
  if (!m) return 0
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100
}
