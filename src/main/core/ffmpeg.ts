// Pembungkus FFmpeg/ffprobe: probe, render dengan progres, dan pembatalan.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { ProbeInfo } from '@shared/types'
import { runtime } from './runtime'

export interface RunOptions {
  cwd?: string
  /** Durasi output (detik) untuk menghitung progres. */
  duration?: number
  onProgress?: (p: number) => void
  onLog?: (line: string) => void
  signal?: AbortSignal
}

export class AbortedError extends Error {
  constructor() {
    super('Dibatalkan oleh pengguna')
    this.name = 'AbortError'
  }
}

export function runProcess(bin: string, args: string[], opts: RunOptions & { onStdout?: (s: string) => void; onStderr?: (s: string) => void } = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new AbortedError())
    const child = spawn(bin, args, { cwd: opts.cwd, windowsHide: true })
    let stdout = ''
    let stderr = ''
    const onAbort = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* abaikan */
      }
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString()
      stdout += s
      if (stdout.length > 4_000_000) stdout = stdout.slice(-2_000_000)
      opts.onStdout?.(s)
    })
    child.stderr.on('data', (d: Buffer) => {
      const s = d.toString()
      stderr += s
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000)
      opts.onStderr?.(s)
    })
    child.on('error', (err) => {
      opts.signal?.removeEventListener('abort', onAbort)
      reject(err)
    })
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort)
      if (opts.signal?.aborted) return reject(new AbortedError())
      if (code === 0) resolve({ stdout, stderr })
      else {
        const tail = stderr
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .slice(-6)
          .join('\n')
        reject(new Error(tail || `Proses berhenti dengan kode ${code}`))
      }
    })
  })
}

/** Jalankan FFmpeg dengan laporan progres dari -progress. */
export function runFfmpeg(args: string[], opts: RunOptions = {}): Promise<void> {
  const full = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args]
  let buf = ''
  return runProcess(runtime().ffmpegPath, full, {
    ...opts,
    onStdout: (s) => {
      buf += s
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/)
        if (m && opts.duration && opts.duration > 0) {
          const sec = Number(m[1]) / 1_000_000
          opts.onProgress?.(Math.min(0.999, Math.max(0, sec / opts.duration)))
        }
        if (line.startsWith('progress=end')) opts.onProgress?.(1)
      }
    },
    onStderr: (s) => {
      if (opts.onLog) for (const l of s.split(/\r?\n/)) if (l.trim()) opts.onLog(l)
    }
  }).then(() => undefined)
}

export async function probe(filePath: string): Promise<ProbeInfo> {
  const name = path.basename(filePath)
  let size = 0
  try {
    size = fs.statSync(filePath).size
  } catch {
    return { path: filePath, name, size: 0, duration: 0, width: 0, height: 0, rotation: 0, fps: 0, hasAudio: false, ok: false, error: 'File tidak ditemukan.' }
  }
  try {
    const { stdout } = await runProcess(runtime().ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath])
    const data = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: {
        codec_type: string
        codec_name?: string
        width?: number
        height?: number
        duration?: string
        avg_frame_rate?: string
        r_frame_rate?: string
        tags?: { rotate?: string }
        side_data_list?: { rotation?: number }[]
      }[]
    }
    const v = data.streams?.find((s) => s.codec_type === 'video' && (s.width ?? 0) > 0)
    const a = data.streams?.find((s) => s.codec_type === 'audio')
    const duration = Number(data.format?.duration ?? v?.duration ?? 0)
    if (!v) return { path: filePath, name, size, duration, width: 0, height: 0, rotation: 0, fps: 0, hasAudio: !!a, ok: false, error: 'Tidak ada stream video di file ini.' }
    let rotation = Number(v.tags?.rotate ?? 0)
    const sd = v.side_data_list?.find((x) => typeof x.rotation === 'number')
    if (sd?.rotation !== undefined) rotation = -Number(sd.rotation)
    rotation = ((Math.round(rotation) % 360) + 360) % 360
    let width = v.width ?? 0
    let height = v.height ?? 0
    if (rotation === 90 || rotation === 270) [width, height] = [height, width]
    const fr = (v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate) ?? '30/1'
    const [n, d] = fr.split('/').map(Number)
    const fps = d ? n / d : n
    if (!(duration > 0)) return { path: filePath, name, size, duration: 0, width, height, rotation, fps, hasAudio: !!a, videoCodec: v.codec_name, ok: false, error: 'Durasi video tidak terbaca. File mungkin rusak.' }
    return { path: filePath, name, size, duration, width, height, rotation, fps: Number.isFinite(fps) ? fps : 30, hasAudio: !!a, videoCodec: v.codec_name, ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      path: filePath,
      name,
      size,
      duration: 0,
      width: 0,
      height: 0,
      rotation: 0,
      fps: 0,
      hasAudio: false,
      ok: false,
      error: /Invalid data|moov atom/i.test(msg) ? 'Video rusak atau tidak terbaca.' : `Tidak bisa membaca video: ${msg.split('\n').pop()}`
    }
  }
}

/**
 * Pemeriksaan mendalam: decode beberapa detik untuk memastikan video benar-benar bisa dibaca.
 */
export async function verifyDecodable(filePath: string, seconds = 2, signal?: AbortSignal): Promise<string | null> {
  try {
    await runProcess(runtime().ffmpegPath, ['-hide_banner', '-v', 'error', '-xerror', '-t', String(seconds), '-i', filePath, '-f', 'null', '-'], { signal })
    return null
  } catch (err) {
    if (err instanceof AbortedError) throw err
    return 'Video rusak: gagal dibaca saat diuji.'
  }
}

export async function extractFrame(input: string, time: number, outPath: string, vf?: string, cwd?: string): Promise<string> {
  const args = ['-hide_banner', '-nostdin', '-y', '-ss', String(Math.max(0, time)), '-i', input, '-frames:v', '1']
  if (vf) args.push('-vf', vf)
  args.push('-q:v', '3', outPath)
  await runProcess(runtime().ffmpegPath, args, { cwd })
  return outPath
}

export async function ffmpegVersion(): Promise<string> {
  const { stdout } = await runProcess(runtime().ffmpegPath, ['-version'])
  return stdout.split('\n')[0]?.trim() ?? ''
}

export interface SilenceRange {
  start: number
  end: number
}

/** Deteksi jeda (silence) di audio. */
export async function detectSilence(input: string, opts: { noiseDb?: number; minDuration?: number; start?: number; duration?: number; signal?: AbortSignal; onProgress?: (p: number) => void; total?: number } = {}): Promise<SilenceRange[]> {
  const args = ['-hide_banner', '-nostdin']
  if (opts.start) args.push('-ss', String(opts.start))
  if (opts.duration) args.push('-t', String(opts.duration))
  args.push('-i', input, '-vn', '-af', `silencedetect=noise=${opts.noiseDb ?? -32}dB:d=${opts.minDuration ?? 0.5}`, '-f', 'null', '-')
  const out: SilenceRange[] = []
  let pending: number | null = null
  let buf = ''
  const total = opts.duration ?? opts.total ?? 0
  await runProcess(runtime().ffmpegPath, args, {
    signal: opts.signal,
    onStderr: (s) => {
      buf += s
      const lines = buf.split(/\r?\n|\r/)
      buf = lines.pop() ?? ''
      for (const line of lines) {
        const a = line.match(/silence_start:\s*(-?[\d.]+)/)
        if (a) pending = Math.max(0, Number(a[1]))
        const b = line.match(/silence_end:\s*([\d.]+)/)
        if (b) {
          out.push({ start: pending ?? 0, end: Number(b[1]) })
          pending = null
        }
        const t = line.match(/time=(\d+):(\d+):([\d.]+)/)
        if (t && total > 0) opts.onProgress?.(Math.min(0.99, (Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3])) / total))
      }
    }
  })
  if (pending !== null && total) out.push({ start: pending, end: total })
  const offset = opts.start ?? 0
  return out.map((r) => ({ start: r.start + offset, end: r.end + offset }))
}
