// Tipe & logika murni Modul AI Clipper (tanpa Node/Electron), dipakai main process dan renderer.
import type { CompressQuality, ProbeInfo, WhisperModelSize } from '@shared/types'
import { DEFAULT_HOOK_STYLE, DEFAULT_SUB_STYLE, type TextStyle } from '@shared/ass'
import { chunkWords, ensureWords, sliceWords, type Segment, type TimeRange, type Word } from '@shared/subtitle'
import { parseLines, renderTemplate, rotate } from '@shared/template'

export interface SilenceRange {
  start: number
  end: number
}

export type ClipStatus = 'draft' | 'proses' | 'diekspor' | 'gagal'

export interface Clip {
  id: string
  title: string
  start: number
  end: number
  /** Potong jeda kosong di dalam klip. */
  removeSilence: boolean
  status: ClipStatus
  outputs?: string[]
  error?: string
  exportedAt?: number
  createdAt: number
  /** Nomor variasi (untuk duplikat variasi hook). */
  variant?: number
}

export interface TranscriptInfo {
  segments: Segment[]
  language: string
  model: string
  source: 'whisper' | 'srt'
  createdAt: number
  /** Lama proses transkripsi (detik). */
  elapsed?: number
}

export type ClipLayout = 'tengah' | 'blur'
export type LogoPosition = 'kanan-atas' | 'kiri-atas' | 'kanan-bawah' | 'kiri-bawah'

export interface ClipExportOptions {
  layout: ClipLayout
  burnSubtitle: boolean
  subtitleMode: 'kata' | 'kalimat'
  subStyle: TextStyle
  showTitle: boolean
  titleStyle: TextStyle
  /** Detik judul tampil; 0 = sepanjang klip. */
  titleSeconds: number
  logoPath: string
  logoPosition: LogoPosition
  /** Lebar logo dalam persen lebar video. */
  logoSizePct: number
  quality: CompressQuality
  exportSrt: boolean
  thumbnail: boolean
  captionFile: boolean
  captionTemplate: string
  hashtagTemplate: string
  account: string
  /** Opsi potong jeda. */
  silenceMinGap: number
  silencePad: number
}

export const DEFAULT_CLIP_EXPORT: ClipExportOptions = {
  layout: 'blur',
  burnSubtitle: true,
  subtitleMode: 'kata',
  subStyle: { ...DEFAULT_SUB_STYLE, yPercent: 68 },
  showTitle: true,
  titleStyle: { ...DEFAULT_HOOK_STYLE, fontSize: 60, yPercent: 16 },
  titleSeconds: 0,
  logoPath: '',
  logoPosition: 'kanan-atas',
  logoSizePct: 16,
  quality: 'seimbang',
  exportSrt: true,
  thumbnail: true,
  captionFile: true,
  captionTemplate: '{judul_klip}\n\nSimak sampai habis ya.',
  hashtagTemplate: '#shorts #reels #podcast #fyp',
  account: '',
  silenceMinGap: 0.6,
  silencePad: 0.12
}

export interface ClipperProject {
  version: 1
  id: string
  name: string
  sourcePath: string
  probe: ProbeInfo
  createdAt: number
  updatedAt: number
  transcript?: TranscriptInfo
  silences?: { ranges: SilenceRange[]; noiseDb: number; minDuration: number; createdAt: number }
  clips: Clip[]
  exportOptions?: ClipExportOptions
  /** Template judul klip terakhir yang dipakai. */
  titleTemplate?: string
  /** ID klip yang pernah berhasil diekspor (untuk batas paket gratis per video). Hanya diubah main process. */
  exportedClipIds?: string[]
}

export interface ClipperProjectSummary {
  id: string
  name: string
  sourcePath: string
  duration: number
  hasTranscript: boolean
  segmentCount: number
  clipCount: number
  createdAt: number
  updatedAt: number
  sourceExists: boolean
}

export interface ModelStatus {
  size: WhisperModelSize
  label: string
  file: string
  approxMb: number
  note: string
  path: string
  downloaded: boolean
  sizeMb: number
}

export interface ClipperStatus {
  whisper: { ok: boolean; path: string; message?: string }
  models: ModelStatus[]
  selectedModel: WhisperModelSize
  threads: number
}

export type ClipperProgress =
  | { type: 'model'; size: WhisperModelSize; progress: number; receivedMb: number; totalMb: number; done?: boolean; error?: string }
  | { type: 'transcribe'; projectId: string; phase: 'audio' | 'model' | 'whisper' | 'simpan'; progress: number; etaSeconds?: number; message: string; done?: boolean; error?: string }
  | { type: 'silence'; projectId: string; progress: number; done?: boolean; error?: string }
  | { type: 'clipStatus'; projectId: string; clipId: string; status: ClipStatus; outputs?: string[]; error?: string }

export const TRANSCRIBE_LANGUAGES: { value: string; label: string }[] = [
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'en', label: 'Inggris' },
  { value: 'ms', label: 'Melayu' },
  { value: 'jw', label: 'Jawa' },
  { value: 'su', label: 'Sunda' },
  { value: 'ar', label: 'Arab' },
  { value: 'zh', label: 'Mandarin' },
  { value: 'ja', label: 'Jepang' },
  { value: 'ko', label: 'Korea' },
  { value: 'auto', label: 'Deteksi otomatis' }
]

export const CLIP_MIN_SECONDS = 8
export const CLIP_SHORT_SECONDS = 60
export const CLIP_MAX_SECONDS = 180

export function newId(prefix = 'c'): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export function clipDuration(c: { start: number; end: number }): number {
  return Math.max(0, c.end - c.start)
}

export interface ClipWarning {
  tone: 'warning' | 'info' | 'error'
  message: string
}

/** Peringatan durasi klip (durasi tetap bebas). */
export function clipWarnings(c: { start: number; end: number }, sourceDuration?: number): ClipWarning[] {
  const out: ClipWarning[] = []
  const d = clipDuration(c)
  if (d <= 0.2) out.push({ tone: 'error', message: 'Waktu akhir harus setelah waktu mulai.' })
  else if (d < CLIP_MIN_SECONDS) out.push({ tone: 'warning', message: `Klip sangat pendek (${d.toFixed(1)} detik). Disarankan minimal ${CLIP_MIN_SECONDS} detik.` })
  else if (d > CLIP_MAX_SECONDS) out.push({ tone: 'warning', message: `Klip panjang (${Math.round(d)} detik). Banyak platform video pendek membatasi durasi; pertimbangkan dipotong.` })
  else if (d > CLIP_SHORT_SECONDS) out.push({ tone: 'info', message: 'Lebih dari 60 detik: YouTube Shorts lama membatasi 60 detik, cek aturan platform tujuan.' })
  if (sourceDuration && c.end > sourceDuration + 0.5) out.push({ tone: 'error', message: 'Waktu akhir melebihi durasi video.' })
  return out
}

/** Titik tengah jeda terdekat dari waktu t (dalam jarak maxDistance detik). */
export function snapToPause(t: number, silences: SilenceRange[], maxDistance = 3): number | null {
  let best: number | null = null
  let bestDist = Infinity
  for (const s of silences) {
    // Bila t berada di dalam jeda, pakai titik tengahnya.
    const mid = (s.start + s.end) / 2
    const dist = t >= s.start && t <= s.end ? 0 : Math.min(Math.abs(t - s.start), Math.abs(t - s.end), Math.abs(t - mid))
    if (dist < bestDist && dist <= maxDistance) {
      bestDist = dist
      best = mid
    }
  }
  return best
}

/**
 * Rentang yang dipertahankan bila jeda di dalam klip dibuang.
 * Jeda yang lebih pendek dari minGap dibiarkan; setiap potongan diberi bantalan `pad` agar kata tidak terpotong.
 * Hasil dalam waktu sumber, berurutan, minimal satu rentang.
 */
export function computeKeepRanges(range: TimeRange, silences: SilenceRange[], opts: { minGap?: number; pad?: number; minKeep?: number } = {}): TimeRange[] {
  const minGap = opts.minGap ?? 0.6
  const pad = opts.pad ?? 0.12
  const minKeep = opts.minKeep ?? 0.08
  const cuts = silences
    .map((s) => ({ start: s.start <= range.start ? range.start : s.start + pad, end: s.end >= range.end ? range.end : s.end - pad }))
    .filter((s) => s.end - s.start >= Math.max(0.05, minGap - 2 * pad))
    .sort((a, b) => a.start - b.start)
  const keep: TimeRange[] = []
  let cursor = range.start
  for (const c of cuts) {
    if (c.start <= cursor + 1e-6) {
      cursor = Math.max(cursor, c.end)
      continue
    }
    keep.push({ start: cursor, end: c.start })
    cursor = c.end
  }
  if (range.end > cursor) keep.push({ start: cursor, end: range.end })
  const filtered = keep.filter((k) => k.end - k.start >= minKeep)
  return filtered.length ? filtered.map((k) => ({ start: round3(k.start), end: round3(k.end) })) : [{ start: range.start, end: range.end }]
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function keepDuration(keep: TimeRange[]): number {
  return keep.reduce((a, k) => a + (k.end - k.start), 0)
}

/** Kata-kata klip dengan waktu relatif terhadap awal klip (setelah jeda dibuang). */
export function clipWords(segments: Segment[], range: TimeRange, keep?: TimeRange[]): Word[] {
  const words = sliceWords(segments, range, keep && keep.length ? keep : undefined)
  // Rapikan tumpang-tindih agar sorotan kata tidak melompat.
  for (let i = 1; i < words.length; i++) {
    if (words[i].start < words[i - 1].start) words[i].start = words[i - 1].start
    if (words[i - 1].end > words[i].start) words[i - 1].end = Math.max(words[i - 1].start + 0.05, words[i].start)
  }
  return words
}

/**
 * Segmen kalimat untuk klip (waktu klip), dipecah per baris pendek agar muat di video vertikal.
 */
export function clipSentenceSegments(segments: Segment[], range: TimeRange, keep?: TimeRange[], maxWords = 7, maxChars = 38): Segment[] {
  const out: Segment[] = []
  for (const seg of segments) {
    if (seg.end < range.start || seg.start > range.end) continue
    const words = clipWords([seg], range, keep)
    if (!words.length) continue
    for (const chunk of chunkWords(words, maxWords, maxChars, 1.5)) {
      out.push({ id: `${seg.id}-${out.length}`, start: chunk[0].start, end: chunk[chunk.length - 1].end, text: chunk.map((w) => w.text).join(' ') })
    }
  }
  for (let i = 1; i < out.length; i++) if (out[i - 1].end > out[i].start) out[i - 1].end = out[i].start
  return out.filter((s) => s.end > s.start)
}

/** Teks transkrip di dalam rentang (untuk judul otomatis/caption). */
export function textInRange(segments: Segment[], range: TimeRange): string {
  return segments
    .filter((s) => s.end > range.start && s.start < range.end)
    .map((s) => s.text.trim())
    .join(' ')
    .trim()
}

/** Judul klip dari template: satu baris = satu variasi, dirotasi per indeks. */
export function titleFromTemplate(template: string, index: number, vars: { judul_klip?: string; akun?: string; tanggal?: string }): string {
  const lines = parseLines(template)
  const line = rotate(lines, index) ?? '{judul_klip}'
  const r = renderTemplate(line, vars)
  return r.text.trim() || vars.judul_klip || ''
}

/** Judul cadangan dari kalimat pertama klip. */
export function autoTitle(segments: Segment[], range: TimeRange, maxChars = 60): string {
  const text = textInRange(segments, range)
  if (!text) return ''
  const first = text.split(/(?<=[.!?])\s+/)[0] ?? text
  if (first.length <= maxChars) return first.replace(/[.,;:]+$/, '')
  return `${first.slice(0, maxChars).replace(/\s+\S*$/, '')}…`
}

/** Baca waktu "mm:ss", "h:mm:ss", "ss", dengan desimal titik/koma. */
export function parseTimeInput(value: string): number | null {
  const v = value.trim().replace(',', '.')
  if (!v) return null
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v)
  const parts = v.split(':')
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null
  const nums = parts.map(Number)
  return nums.length === 2 ? nums[0] * 60 + nums[1] : nums[0] * 3600 + nums[1] * 60 + nums[2]
}

/** Teks waktu untuk input: m:ss.d */
export function formatTimeInput(sec: number): string {
  const s = Math.max(0, sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = s % 60
  const secStr = rest.toFixed(1).padStart(4, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${secStr}` : `${m}:${secStr}`
}

/** Normalisasi segmen setelah diedit: id unik, waktu terurut, kata disesuaikan dengan teks. */
export function normalizeSegments(segments: Segment[]): Segment[] {
  const used = new Set<string>()
  return [...segments]
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end))
    .sort((a, b) => a.start - b.start)
    .map((s) => {
      let id = s.id || newId('s')
      while (used.has(id)) id = newId('s')
      used.add(id)
      const seg: Segment = { id, start: s.start, end: Math.max(s.end, s.start + 0.05), text: s.text }
      const words = ensureWords({ ...seg, words: s.words })
      return { ...seg, words }
    })
}

/** Cari indeks segmen yang memuat kata kunci (tanpa membedakan huruf besar/kecil). */
export function searchSegments(segments: Segment[], query: string): number[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: number[] = []
  segments.forEach((s, i) => {
    if (s.text.toLowerCase().includes(q)) out.push(i)
  })
  return out
}
