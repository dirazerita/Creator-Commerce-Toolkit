// Transkripsi lokal dengan whisper.cpp (whisper-cli): bangun argumen, jalankan dengan progres & batal, parse JSON.
// Tidak mengimpor electron agar bisa diuji di Node biasa.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { UserError } from '@shared/errors'
import { ensureWords, type Segment, type Word } from '@shared/subtitle'
import { AbortedError, runFfmpeg, runProcess } from '../../core/ffmpeg'
import { makeTempDir, removeDir } from '../../core/runtime'

// ---------------- Parser JSON whisper.cpp ----------------

interface WhisperToken {
  text?: string
  offsets?: { from?: number; to?: number }
  timestamps?: { from?: string; to?: string }
  id?: number
  p?: number
}

interface WhisperItem {
  offsets?: { from?: number; to?: number }
  timestamps?: { from?: string; to?: string }
  text?: string
  tokens?: WhisperToken[]
}

export interface WhisperJson {
  result?: { language?: string }
  params?: { language?: string; model?: string }
  transcription?: WhisperItem[]
}

/** Token khusus whisper: [_BEG_], [_TT_123], [_SOT_], [_EOT_], <|endoftext|>, dsb. */
export function isSpecialToken(text: string): boolean {
  const t = text.trim()
  return /^\[_[A-Z]+_?\d*\]$/.test(t) || /^<\|[^|]*\|>$/.test(t) || /^\[_TT_\d+\]$/.test(t)
}

/** Anotasi non-ucapan seperti [BLANK_AUDIO], [Musik], (tertawa). */
export function isNonSpeech(text: string): boolean {
  return /^(\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+[^♪]*♪*)$/.test(text.trim())
}

function tsToSec(ts?: string): number {
  if (!ts) return NaN
  const m = ts.trim().match(/(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/)
  if (!m) return NaN
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000
}

function offsetSec(o: { from?: number; to?: number } | undefined, t: { from?: string; to?: string } | undefined, key: 'from' | 'to'): number {
  const v = o?.[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v / 1000
  return tsToSec(t?.[key])
}

const PUNCT_ONLY = /^[\p{P}\p{S}]+$/u

/** Bersihkan teks: buang karakter pengganti (byte UTF-8 terpotong) dan spasi ganda. */
function cleanText(t: string): string {
  return t.replace(/\uFFFD/g, '').replace(/\s+/g, ' ')
}

/**
 * Gabungkan token menjadi kata. Token yang diawali spasi memulai kata baru;
 * token tanpa spasi (sambungan kata) dan tanda baca menempel ke kata sebelumnya.
 */
export function tokensToWords(tokens: WhisperToken[], segStart: number, segEnd: number): Word[] {
  const words: Word[] = []
  let cur: { text: string; start: number; end: number } | null = null
  const push = () => {
    if (cur && cur.text.trim()) words.push({ text: cur.text.trim(), start: cur.start, end: cur.end })
    cur = null
  }
  for (const tok of tokens) {
    const raw = tok.text ?? ''
    if (!raw || isSpecialToken(raw)) continue
    const text = cleanText(raw)
    if (!text.trim()) continue
    let from = offsetSec(tok.offsets, tok.timestamps, 'from')
    let to = offsetSec(tok.offsets, tok.timestamps, 'to')
    if (!Number.isFinite(from)) from = cur ? cur.end : segStart
    if (!Number.isFinite(to)) to = from
    from = Math.min(Math.max(from, segStart), segEnd)
    to = Math.min(Math.max(to, from), segEnd)
    const startsWord = /^\s/.test(text)
    const punct = PUNCT_ONLY.test(text.trim())
    if (cur && (!startsWord || punct)) {
      cur.text += startsWord ? text.trim() : text
      cur.end = Math.max(cur.end, to)
    } else {
      push()
      cur = { text, start: from, end: to }
    }
  }
  push()
  // Pastikan berurutan dan punya durasi minimal.
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (i > 0 && w.start < words[i - 1].start) w.start = words[i - 1].start
    if (w.end <= w.start) w.end = Math.min(segEnd, w.start + 0.08)
    if (w.end <= w.start) w.end = w.start + 0.01
  }
  return words
}

function normalizeForCompare(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** Ubah JSON whisper.cpp (-oj / -ojf) menjadi Segment[] berisi kata per kata bila tersedia. */
export function parseWhisperJson(input: string | WhisperJson): { segments: Segment[]; language?: string } {
  let data: WhisperJson
  if (typeof input === 'string') data = parseJsonLoose(input)
  else data = input
  const items = Array.isArray(data?.transcription) ? data.transcription : []
  const segments: Segment[] = []
  for (const item of items) {
    const text = normalizeForCompare(cleanText(item.text ?? ''))
    let start = offsetSec(item.offsets, item.timestamps, 'from')
    let end = offsetSec(item.offsets, item.timestamps, 'to')
    if (!Number.isFinite(start)) start = segments.length ? segments[segments.length - 1].end : 0
    if (!Number.isFinite(end) || end < start) end = start
    if (!text || isSpecialToken(text) || isNonSpeech(text)) continue
    if (end - start < 0.05) end = start + Math.max(0.3, text.split(' ').length * 0.25)
    const seg: Segment = { id: `s${segments.length + 1}`, start, end, text }
    if (Array.isArray(item.tokens) && item.tokens.length) {
      const words = tokensToWords(item.tokens, start, end)
      const joined = normalizeForCompare(words.map((w) => w.text).join(' '))
      if (words.length && joined === text) seg.words = words
    }
    seg.words = ensureWords(seg)
    segments.push(seg)
  }
  return { segments, language: data?.result?.language ?? data?.params?.language }
}

/** JSON.parse yang toleran: buang BOM dan karakter kontrol yang kadang lolos dari whisper.cpp versi lama. */
export function parseJsonLoose(text: string): WhisperJson {
  const s = text.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(s) as WhisperJson
  } catch {
    // eslint-disable-next-line no-control-regex
    const cleaned = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/,\s*([\]}])/g, '$1')
    try {
      return JSON.parse(cleaned) as WhisperJson
    } catch {
      throw new UserError('Hasil transkripsi whisper.cpp tidak bisa dibaca (JSON rusak). Coba ulangi atau pilih model lain.')
    }
  }
}

// ---------------- Menjalankan whisper-cli ----------------

export interface WhisperArgsInput {
  model: string
  audio: string
  language: string
  outBase: string
  threads?: number
  translate?: boolean
  prompt?: string
}

export function defaultThreads(): number {
  const n = os.cpus()?.length || 4
  return Math.max(1, Math.min(8, n - 1 || 1))
}

export function buildWhisperArgs(i: WhisperArgsInput): string[] {
  const args = ['-m', i.model, '-f', i.audio, '-l', i.language || 'id', '-oj', '-ojf', '-of', i.outBase, '-pp', '-t', String(i.threads ?? defaultThreads())]
  if (i.translate) args.push('-tr')
  if (i.prompt) args.push('--prompt', i.prompt)
  return args
}

export interface WhisperRunOptions {
  cwd?: string
  signal?: AbortSignal
  /** Durasi audio (detik) untuk progres cadangan dari timestamp segmen. */
  duration?: number
  onProgress?: (p: number) => void
  onLog?: (line: string) => void
}

/** Ambil progres dari baris "progress = NN%" atau timestamp segmen "[00:01:02.000 --> 00:01:05.000]". */
export function parseWhisperProgress(line: string, duration?: number): number | null {
  const m = line.match(/progress\s*=\s*(\d+(?:\.\d+)?)\s*%/)
  if (m) return Math.min(1, Number(m[1]) / 100)
  if (duration && duration > 0) {
    const t = line.match(/\[\s*\d+:\d{2}:\d{2}[.,]\d{3}\s*-->\s*(\d+):(\d{2}):(\d{2})[.,](\d{3})\s*\]/)
    if (t) return Math.min(0.99, (Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) + Number(t[4]) / 1000) / duration)
  }
  return null
}

export function whisperErrorMessage(raw: string): string {
  if (/failed to (load|open|initialize).*model|invalid model|bad magic|failed to read/i.test(raw)) return 'File model subtitle rusak atau tidak cocok. Hapus model lalu unduh ulang.'
  if (/failed to (read|open) (audio|input)|failed to read WAV|error: input file not found/i.test(raw)) return 'Audio tidak bisa dibaca oleh whisper.cpp.'
  if (/unknown language|invalid language/i.test(raw)) return 'Bahasa yang dipilih tidak didukung model ini.'
  if (/out of memory|bad_alloc|Cannot allocate/i.test(raw)) return 'Memori (RAM) tidak cukup untuk model ini. Pilih model yang lebih kecil.'
  if (/ENOENT|not found|cannot find/i.test(raw)) return 'Program whisper.cpp tidak ditemukan. Atur lokasinya di Pengaturan atau instal ulang aplikasi.'
  if (/3221225781|0xC0000135|dll/i.test(raw)) return 'whisper.cpp gagal dijalankan karena file DLL pendukung tidak ada. Instal ulang aplikasi atau "Microsoft Visual C++ Redistributable".'
  return `whisper.cpp gagal: ${raw.split(/\r?\n/).filter(Boolean).slice(-1)[0]?.slice(0, 200) ?? raw}`
}

/** Jalankan binary whisper.cpp; progres dari stderr/stdout; batal via signal. */
export async function runWhisper(bin: string, args: string[], opts: WhisperRunOptions = {}): Promise<void> {
  let best = 0
  let buf = ''
  const handle = (s: string) => {
    buf += s
    const lines = buf.split(/\r?\n|\r/)
    buf = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      opts.onLog?.(line)
      const p = parseWhisperProgress(line, opts.duration)
      if (p !== null && p > best) {
        best = p
        opts.onProgress?.(p)
      }
    }
  }
  try {
    await runProcess(bin, args, { cwd: opts.cwd, signal: opts.signal, onStdout: handle, onStderr: handle })
  } catch (err) {
    if (err instanceof AbortedError || opts.signal?.aborted) throw new AbortedError()
    const raw = err instanceof Error ? `${err.message} ${(err as NodeJS.ErrnoException).code ?? ''}` : String(err)
    throw new UserError(whisperErrorMessage(raw))
  }
  opts.onProgress?.(1)
}

// ---------------- Alur lengkap ----------------

export interface TranscribeOptions {
  whisperPath: string
  modelPath: string
  language: string
  threads?: number
  signal?: AbortSignal
  duration?: number
  /** phase: audio (ekstrak audio) lalu whisper. */
  onProgress?: (phase: 'audio' | 'whisper', p: number) => void
  onLog?: (line: string) => void
  keepWorkDir?: boolean
}

export interface TranscribeResult {
  segments: Segment[]
  language: string
  elapsed: number
}

/** Ekstrak audio 16 kHz mono WAV dengan FFmpeg. */
export async function extractAudio(input: string, outWav: string, opts: { cwd?: string; duration?: number; signal?: AbortSignal; onProgress?: (p: number) => void } = {}): Promise<void> {
  await runFfmpeg(['-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outWav], {
    cwd: opts.cwd,
    duration: opts.duration,
    signal: opts.signal,
    onProgress: opts.onProgress
  })
}

function linkOrPath(src: string, dir: string, name: string): string {
  // Hard link ke folder kerja agar path argumen hanya ASCII (aman untuk nama pengguna Windows non-ASCII).
  const target = path.join(dir, name)
  try {
    fs.linkSync(src, target)
    return name
  } catch {
    return src
  }
}

/**
 * Transkripsi satu file video/audio. Audio diekstrak ke folder kerja sementara dan
 * whisper.cpp dijalankan dengan cwd folder tersebut serta path relatif.
 */
export async function transcribeFile(input: string, o: TranscribeOptions): Promise<TranscribeResult> {
  if (!o.whisperPath || !fs.existsSync(o.whisperPath)) throw new UserError('Program whisper.cpp tidak ditemukan. Atur lokasinya di Pengaturan, atau impor file SRT sebagai transkrip.')
  if (!o.modelPath || !fs.existsSync(o.modelPath)) throw new UserError('Model subtitle belum diunduh. Unduh model terlebih dahulu.')
  const t0 = Date.now()
  const work = makeTempDir('whisper')
  try {
    await extractAudio(input, 'audio.wav', { cwd: work, duration: o.duration, signal: o.signal, onProgress: (p) => o.onProgress?.('audio', p) })
    o.onProgress?.('audio', 1)
    const model = linkOrPath(o.modelPath, work, 'model.bin')
    const args = buildWhisperArgs({ model, audio: 'audio.wav', language: o.language, outBase: 'hasil', threads: o.threads })
    o.onLog?.(`whisper.cpp ${args.join(' ')}`)
    await runWhisper(o.whisperPath, args, { cwd: work, signal: o.signal, duration: o.duration, onProgress: (p) => o.onProgress?.('whisper', p), onLog: o.onLog })
    const jsonPath = path.join(work, 'hasil.json')
    if (!fs.existsSync(jsonPath)) throw new UserError('whisper.cpp selesai tetapi file hasil tidak ditemukan. Pastikan versi whisper.cpp mendukung opsi -oj.')
    const parsed = parseWhisperJson(fs.readFileSync(jsonPath, 'utf8'))
    if (!parsed.segments.length) throw new UserError('Tidak ada ucapan yang terdeteksi. Periksa audio video atau pilih bahasa yang sesuai.')
    return { segments: parsed.segments, language: parsed.language ?? o.language, elapsed: (Date.now() - t0) / 1000 }
  } finally {
    if (!o.keepWorkDir) removeDir(work)
  }
}
