// Lokasi binary sidecar, font, dan data. Tidak mengimpor electron agar bisa diuji di Node biasa.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export interface Runtime {
  ffmpegPath: string
  ffprobePath: string
  whisperPath: string
  fontsDir: string
  resourcesDir: string
  userDataDir: string
  tempDir: string
  modelsDir: string
  isPackaged: boolean
  appVersion: string
}

let current: Runtime | null = null

function unpacked(p: string): string {
  return p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`).replace('app.asar/', 'app.asar.unpacked/')
}

function exists(p: string): boolean {
  try {
    return !!p && fs.existsSync(p)
  } catch {
    return false
  }
}

function resolveFfmpeg(): string {
  if (process.env.CCT_FFMPEG_PATH) return process.env.CCT_FFMPEG_PATH
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require('ffmpeg-static') as string | null
    if (p && exists(unpacked(p))) return unpacked(p)
  } catch {
    /* lanjut */
  }
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
}

function resolveFfprobe(): string {
  if (process.env.CCT_FFPROBE_PATH) return process.env.CCT_FFPROBE_PATH
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = (require('ffprobe-static') as { path: string }).path
    if (p && exists(unpacked(p))) return unpacked(p)
  } catch {
    /* lanjut */
  }
  return process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
}

export function findWhisperBinary(resourcesDir: string, custom?: string): string {
  if (custom && exists(custom)) return custom
  if (process.env.CCT_WHISPER_PATH) return process.env.CCT_WHISPER_PATH
  const names = process.platform === 'win32' ? ['whisper-cli.exe', 'main.exe'] : ['whisper-cli', 'main']
  const dirs = [path.join(resourcesDir, 'bin', 'whisper'), path.join(resourcesDir, 'bin', 'whisper', 'Release')]
  for (const d of dirs) for (const n of names) if (exists(path.join(d, n))) return path.join(d, n)
  return ''
}

export function initRuntime(opts: { resourcesDir: string; userDataDir: string; isPackaged: boolean; appVersion: string; whisperCustom?: string }): Runtime {
  const tempDir = path.join(os.tmpdir(), 'creator-commerce-toolkit')
  const modelsDir = path.join(opts.userDataDir, 'models')
  fs.mkdirSync(tempDir, { recursive: true })
  fs.mkdirSync(modelsDir, { recursive: true })
  current = {
    ffmpegPath: resolveFfmpeg(),
    ffprobePath: resolveFfprobe(),
    whisperPath: findWhisperBinary(opts.resourcesDir, opts.whisperCustom),
    fontsDir: path.join(opts.resourcesDir, 'fonts'),
    resourcesDir: opts.resourcesDir,
    userDataDir: opts.userDataDir,
    tempDir,
    modelsDir,
    isPackaged: opts.isPackaged,
    appVersion: opts.appVersion
  }
  return current
}

export function runtime(): Runtime {
  if (!current) throw new Error('Runtime belum diinisialisasi')
  return current
}

export function setWhisperPath(p: string): void {
  if (current) current.whisperPath = p
}

/** Buat folder kerja sementara unik. */
export function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(runtime().tempDir, `${prefix}-`))
  return dir
}

export function removeDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    /* abaikan */
  }
}

/** Salin font bawaan ke folder kerja agar FFmpeg/libass bisa memakai path relatif (aman untuk path Windows). */
export function copyFontsTo(dir: string): string {
  const target = path.join(dir, 'fonts')
  fs.mkdirSync(target, { recursive: true })
  const src = runtime().fontsDir
  if (exists(src)) {
    for (const f of fs.readdirSync(src)) {
      if (/\.(otf|ttf)$/i.test(f)) fs.copyFileSync(path.join(src, f), path.join(target, f))
    }
  }
  return 'fonts'
}
