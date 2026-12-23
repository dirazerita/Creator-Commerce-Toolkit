// Logika murni Modul Batch Video: data produk, variabel template, hook, caption, tata letak teks di area aman,
// dan penyusunan filter graph FFmpeg. Tanpa Node/Electron agar bisa diuji dan dipakai renderer untuk pratinjau.
import type { CompressQuality } from '@shared/types'
import { DISCLOSURE_KEYWORDS, QUALITY_PRESETS, type PlatformPreset } from '@shared/constants'
import type { TextStyle } from '@shared/ass'
import type { Segment } from '@shared/subtitle'
import { formatDateId, formatRupiah, hasDisclosure, normalizeHashtags, parseLines, parseNumber, renderTemplate, rotate, type TemplateVars } from '@shared/template'
import { applyRenamePattern } from '@shared/filename'
import type { CropMode, LogoPosition, Product, ProductColumnMap, ThumbMode, VideoSettings } from './types'

// ---------------------------------------------------------------------------
// Data produk
// ---------------------------------------------------------------------------

/** Kandidat nama kolom untuk menebak pemetaan (dipakai bersama guessColumn di main). */
export const PRODUCT_COLUMN_CANDIDATES: Record<keyof ProductColumnMap, string[]> = {
  nama: ['nama_produk', 'nama produk', 'nama', 'produk', 'product name', 'product', 'judul', 'title', 'name'],
  harga: ['harga', 'harga jual', 'price', 'harga_produk', 'harga promo'],
  komisi: ['komisi', 'commission', 'komisi affiliate', 'fee', 'persen komisi'],
  link: ['link affiliate', 'link_affiliate', 'link', 'url', 'tautan', 'affiliate link', 'link produk'],
  toko: ['toko', 'nama toko', 'shop', 'store', 'seller', 'penjual'],
  sku: ['sku', 'kode', 'kode produk', 'kode_produk', 'id produk', 'product id', 'id']
}

export const PRODUCT_FIELD_LABEL: Record<keyof ProductColumnMap, string> = {
  nama: 'Nama produk',
  harga: 'Harga',
  komisi: 'Komisi',
  link: 'Link affiliate',
  toko: 'Toko',
  sku: 'SKU / kode (opsional)'
}

/** Ubah baris sheet menjadi daftar produk sesuai pemetaan kolom. Baris tanpa nama produk dilewati. */
export function rowsToProducts(rows: Record<string, string>[], map: ProductColumnMap): Product[] {
  const used = new Set<string>()
  const out: Product[] = []
  const val = (row: Record<string, string>, key: keyof ProductColumnMap) => (map[key] ? String(row[map[key]] ?? '').trim() : '')
  rows.forEach((row, i) => {
    const nama = val(row, 'nama')
    if (!nama) return
    const sku = val(row, 'sku')
    let id = sku ? `sku:${sku}` : `baris:${i + 1}`
    let n = 2
    while (used.has(id)) id = `${sku ? `sku:${sku}` : `baris:${i + 1}`}#${n++}`
    used.add(id)
    out.push({ id, nama, harga: val(row, 'harga'), komisi: val(row, 'komisi'), link: val(row, 'link'), toko: val(row, 'toko'), sku })
  })
  return out
}

/** Kata kunci untuk pencocokan nama file video ke produk. */
export function productKeys(p: Product): string[] {
  return [p.sku, p.nama].filter(Boolean)
}

// ---------------------------------------------------------------------------
// Variabel template, hook, caption
// ---------------------------------------------------------------------------

/** Nama platform tanpa rasio: "TikTok 9:16" -> "TikTok". */
export function platformName(preset: PlatformPreset): string {
  return preset.label.replace(/\s*\d+:\d+\s*$/, '').trim()
}

/** Harga angka mentah ("89000") menjadi "Rp89.000"; teks lain dibiarkan. */
export function formatPrice(raw: string): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if (/rp/i.test(s)) return s
  const n = parseNumber(s)
  return Number.isFinite(n) && /^[\d.,\s]+$/.test(s) ? formatRupiah(n) : s
}

/** Komisi angka ("10") menjadi "10%". */
export function formatCommission(raw: string): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if (/^\d+([.,]\d+)?$/.test(s) && parseNumber(s) <= 100) return `${s.replace('.', ',')}%`
  return s
}

export function templateVars(product: Product | undefined, preset: PlatformPreset, extra: { akun?: string; date?: Date } = {}): TemplateVars {
  return {
    nama_produk: product?.nama,
    harga: product ? formatPrice(product.harga) : undefined,
    komisi: product ? formatCommission(product.komisi) : undefined,
    toko: product?.toko,
    link: product?.link,
    sku: product?.sku,
    platform: platformName(preset),
    tanggal: formatDateId(extra.date ?? new Date()),
    akun: extra.akun
  }
}

/** Hook ke-`index` (1 = pertama) dengan rotasi daftar hook, sudah diisi variabel. */
export function pickHook(template: string, index: number, vars: TemplateVars): string {
  const hook = rotate(parseLines(template), Math.max(0, index - 1))
  if (!hook) return ''
  return renderTemplate(hook, vars).text
}

export interface CaptionResult {
  text: string
  missing: string[]
  /** Caption asli (sebelum disclosure otomatis) sudah memuat pengungkapan affiliate. */
  hadDisclosure: boolean
  disclosureAdded: boolean
  /** Caption akhir memuat pengungkapan affiliate. */
  hasDisclosure: boolean
  length: number
  limit: number
  overLimit: boolean
  hashtags: string[]
}

export function buildCaption(caption: VideoSettings['caption'], preset: PlatformPreset, vars: TemplateVars): CaptionResult {
  const body = renderTemplate(caption.template ?? '', vars)
  const tagSource = renderTemplate(caption.hashtagTemplate ?? '', vars)
  const lowBody = body.text.toLowerCase()
  const tags = normalizeHashtags(`${tagSource.text} ${caption.includePresetHashtags ? preset.hashtagHint.join(' ') : ''}`).filter(
    (t) => !new RegExp(`${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u').test(lowBody)
  )
  let text = body.text
  if (tags.length) text = text ? `${text}\n\n${tags.join(' ')}` : tags.join(' ')
  const hadDisclosure = hasDisclosure(text, DISCLOSURE_KEYWORDS)
  let disclosureAdded = false
  if (!hadDisclosure && caption.autoDisclosure && caption.disclosureText.trim()) {
    text = text ? `${text}\n\n${caption.disclosureText.trim()}` : caption.disclosureText.trim()
    disclosureAdded = true
  }
  const length = [...text].length
  return {
    text,
    missing: [...new Set([...body.missing, ...tagSource.missing])],
    hadDisclosure,
    disclosureAdded,
    hasDisclosure: hadDisclosure || disclosureAdded,
    length,
    limit: preset.captionLimit,
    overLimit: length > preset.captionLimit,
    hashtags: tags
  }
}

/** Variabel yang butuh data produk. Bila template memakainya tetapi video belum punya produk, tampilkan peringatan. */
export const PRODUCT_VARS = ['nama_produk', 'harga', 'komisi', 'toko', 'link', 'sku']

// ---------------------------------------------------------------------------
// Nama file, durasi, thumbnail
// ---------------------------------------------------------------------------

export function baseNameNoExt(p: string): string {
  const name = p.split(/[\\/]/).pop() ?? p
  return name.replace(/\.[^.]+$/, '')
}

export function outputBaseName(pattern: string, opts: { dateStamp: string; product?: Product; preset: PlatformPreset; index: number; sourcePath: string }): string {
  return applyRenamePattern(pattern, {
    tanggal: opts.dateStamp,
    produk: opts.product?.nama,
    platform: opts.preset.folder,
    nomor: opts.index,
    nama_asli: baseNameNoExt(opts.sourcePath),
    sku: opts.product?.sku
  })
}

export interface Timing {
  /** Detik awal di video sumber. */
  start: number
  /** Lama bagian sumber yang dipakai (detik). */
  sourceDuration: number
  /** Lama video hasil setelah kecepatan (detik). */
  outputDuration: number
  speed: number
}

export function clampSpeed(speed: number): number {
  const s = Number(speed)
  if (!Number.isFinite(s) || s <= 0) return 1
  return Math.round(Math.min(2, Math.max(0.5, s)) * 100) / 100
}

/** Hitung potongan & durasi. Melempar Error berbahasa Indonesia bila hasil terlalu pendek. */
export function computeTiming(duration: number, settings: Pick<VideoSettings, 'trimStart' | 'trimEnd' | 'speed'>, maxOutputSeconds?: number): Timing {
  const start = Math.max(0, Number(settings.trimStart) || 0)
  const end = Math.max(0, Number(settings.trimEnd) || 0)
  const speed = clampSpeed(settings.speed)
  let sourceDuration = duration - start - end
  if (!(sourceDuration >= 0.5)) {
    throw new Error(`Video terlalu pendek setelah dipotong (durasi ${duration.toFixed(1)} detik, potong awal ${start} + akhir ${end} detik).`)
  }
  if (maxOutputSeconds && sourceDuration / speed > maxOutputSeconds) sourceDuration = maxOutputSeconds * speed
  return { start, sourceDuration: round3(sourceDuration), outputDuration: round3(sourceDuration / speed), speed }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function thumbnailTime(mode: ThumbMode, second: number, outputDuration: number): number | null {
  if (mode === 'tanpa') return null
  const last = Math.max(0, outputDuration - 0.25)
  if (mode === 'awal') return Math.min(0.3, last)
  if (mode === 'tengah') return round3(outputDuration / 2)
  if (mode === 'akhir') return round3(last)
  return round3(Math.min(Math.max(0, Number(second) || 0), last))
}

/** Geser segmen SRT (waktu sumber) ke waktu video hasil setelah potong awal dan kecepatan. */
export function mapSegments(segments: Segment[], timing: Timing): Segment[] {
  const out: Segment[] = []
  for (const s of segments) {
    const start = (s.start - timing.start) / timing.speed
    const end = (s.end - timing.start) / timing.speed
    if (end <= 0 || start >= timing.outputDuration) continue
    out.push({ ...s, start: Math.max(0, round3(start)), end: Math.min(timing.outputDuration, round3(end)) })
  }
  return out
}

// ---------------------------------------------------------------------------
// Tata letak teks di area aman
// ---------------------------------------------------------------------------

/**
 * Sesuaikan ukuran huruf agar konsisten: ASS menskalakan ukuran terhadap lebar 1080 px,
 * sehingga untuk video landscape ukuran dikoreksi memakai sisi terpendek.
 */
export function scaledStyle(style: TextStyle, width: number, height: number): TextStyle {
  if (width <= height) return style
  return { ...style, fontSize: Math.round(style.fontSize * (height / width) * 100) / 100 }
}

/** Ukuran huruf dalam piksel video (sesuai perhitungan buildOverlayAss). */
export function fontPx(style: TextStyle, width: number): number {
  return Math.round(style.fontSize * (width / 1080))
}

function boxPadding(style: TextStyle, size: number): number {
  if (style.background === 'kotak') return Math.max(4, Math.round(size * 0.22))
  if (style.background === 'garis') return Math.max(2, Math.round(size * 0.08))
  return 0
}

/**
 * Jumlah huruf maksimal per baris agar teks (rata tengah) tetap di dalam area aman kiri/kanan platform.
 */
export function maxCharsPerLine(style: TextStyle, width: number, safe: PlatformPreset['safe']): number {
  const size = fontPx(style, width)
  const side = Math.max(safe.left, safe.right)
  const available = width * (1 - 2 * side) - 2 * boxPadding(style, size) - width * 0.02
  const charW = size * (style.uppercase ? 0.7 : 0.6)
  return Math.max(6, Math.floor(available / charW))
}

/** Bungkus teks menjadi beberapa baris (pemisah \n) dengan batas huruf per baris. */
export function wrapText(text: string, maxChars: number): string {
  const lines: string[] = []
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let cur = ''
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while ([...word].length > maxChars) {
        if (cur) {
          lines.push(cur)
          cur = ''
        }
        const chars = [...word]
        lines.push(chars.slice(0, maxChars).join(''))
        word = chars.slice(maxChars).join('')
      }
      if (!cur) cur = word
      else if ([...cur].length + 1 + [...word].length <= maxChars) cur += ` ${word}`
      else {
        lines.push(cur)
        cur = word
      }
    }
    if (cur) lines.push(cur)
  }
  return lines.join('\n')
}

/**
 * Batasi posisi vertikal (persen tinggi) agar seluruh blok teks berada di dalam area aman atas/bawah.
 */
export function clampYPercent(style: TextStyle, lineCount: number, width: number, height: number, safe: PlatformPreset['safe']): number {
  const size = fontPx(style, width)
  const pad = boxPadding(style, size)
  const half = (Math.max(1, lineCount) * size * 1.25 + 2 * pad) / 2
  const min = safe.top * height + half + height * 0.005
  const max = (1 - safe.bottom) * height - half - height * 0.005
  const want = (style.yPercent / 100) * height
  const y = min > max ? (min + max) / 2 : Math.min(max, Math.max(min, want))
  return Math.round((y / height) * 1000) / 10
}

/** Siapkan teks + gaya untuk ASS: ukuran disesuaikan, teks dibungkus, posisi dijaga di area aman. */
export function layoutText(text: string, style: TextStyle, width: number, height: number, safe: PlatformPreset['safe']): { text: string; style: TextStyle; lines: number } {
  const st = scaledStyle(style, width, height)
  const wrapped = wrapText(text, maxCharsPerLine(st, width, safe))
  const lines = wrapped ? wrapped.split('\n').length : 1
  return { text: wrapped, style: { ...st, yPercent: clampYPercent(st, lines, width, height, safe) }, lines }
}

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------

/** Posisi logo (piksel) di dalam area aman. Mengembalikan pojok kiri-atas logo. */
export function logoPlacement(position: LogoPosition, preset: PlatformPreset, logoW: number, logoH: number): { x: number; y: number } {
  const W = preset.width
  const H = preset.height
  const m = Math.round(Math.min(W, H) * 0.02)
  const x0 = Math.round(W * preset.safe.left) + m
  const x1 = Math.round(W * (1 - preset.safe.right)) - m
  const y0 = Math.round(H * preset.safe.top) + m
  const y1 = Math.round(H * (1 - preset.safe.bottom)) - m
  const [v, h] = position.split('-') as ['kiri' | 'tengah' | 'kanan', 'atas' | 'bawah']
  const x = v === 'kiri' ? x0 : v === 'kanan' ? x1 - logoW : Math.round((W - logoW) / 2)
  const y = h === 'atas' ? y0 : y1 - logoH
  return { x: Math.max(0, x), y: Math.max(0, y) }
}

export function logoWidthPx(sizePercent: number, preset: PlatformPreset): number {
  const base = Math.min(preset.width, preset.height)
  return even(Math.max(16, Math.round((Math.min(60, Math.max(3, sizePercent)) / 100) * base)))
}

// ---------------------------------------------------------------------------
// Filter graph FFmpeg
// ---------------------------------------------------------------------------

function even(n: number): number {
  const r = Math.round(n)
  return r % 2 === 0 ? r : r + 1
}

/**
 * Rantai filter dasar: resize/crop ke ukuran target. Satu input, satu output (boleh berlabel internal),
 * bisa dipakai di -vf maupun -filter_complex.
 */
export function buildBaseChain(width: number, height: number, crop: { mode: CropMode; offsetX: number; offsetY: number; blurStrength?: number }): string {
  const W = even(width)
  const H = even(height)
  if (crop.mode === 'blur') {
    const bw = even(W / 4)
    const bh = even(H / 4)
    const strength = Math.min(100, Math.max(1, crop.blurStrength ?? 40))
    const radius = Math.max(2, Math.round((strength / 100) * Math.min(bw, bh) * 0.08))
    return [
      'split=2[cct_bg][cct_fg]',
      `[cct_bg]scale=w=${bw}:h=${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=luma_radius=${radius}:luma_power=2,scale=${W}:${H},eq=brightness=-0.06[cct_bgb]`,
      `[cct_fg]scale=w=${W}:h=${H}:force_original_aspect_ratio=decrease:force_divisible_by=2[cct_fgs]`,
      `[cct_bgb][cct_fgs]overlay=x=(W-w)/2:y=(H-h)/2,setsar=1`
    ].join(';')
  }
  const fx = crop.mode === 'manual' ? Math.min(100, Math.max(0, crop.offsetX)) / 100 : 0.5
  const fy = crop.mode === 'manual' ? Math.min(100, Math.max(0, crop.offsetY)) / 100 : 0.5
  return `scale=w=${W}:h=${H}:force_original_aspect_ratio=increase,crop=w=${W}:h=${H}:x=(iw-ow)*${fx}:y=(ih-oh)*${fy},setsar=1`
}

export interface GraphInput {
  width: number
  height: number
  crop: VideoSettings['crop']
  speed: number
  sourceFps: number
  hasAudio: boolean
  loudnorm: boolean
  /** Nama file ASS relatif terhadap folder kerja (cwd FFmpeg). */
  assFile?: string
  fontsDir?: string
  logo?: { inputIndex: number; width: number; opacity: number; x: number; y: number }
  /** Indeks input anullsrc bila video tidak punya audio. */
  silentAudioIndex?: number
}

export interface GraphResult {
  filter: string
  videoMap: string
  audioMap: string
}

export function buildFilterGraph(g: GraphInput): GraphResult {
  const parts: string[] = []
  const speed = clampSpeed(g.speed)
  const pre = [`setpts=${speed === 1 ? 'PTS-STARTPTS' : `(PTS-STARTPTS)/${speed}`}`]
  if (g.sourceFps * speed > 61) pre.push('fps=60')
  parts.push(`[0:v]${pre.join(',')},${buildBaseChain(g.width, g.height, g.crop)}[vbase]`)
  let cur = 'vbase'
  if (g.logo) {
    const op = Math.min(1, Math.max(0.05, g.logo.opacity))
    parts.push(`[${g.logo.inputIndex}:v]scale=w=${g.logo.width}:h=-2,format=rgba,colorchannelmixer=aa=${op.toFixed(2)}[vlogo]`)
    parts.push(`[${cur}][vlogo]overlay=x=${Math.round(g.logo.x)}:y=${Math.round(g.logo.y)}:format=auto:eof_action=repeat[vlg]`)
    cur = 'vlg'
  }
  if (g.assFile) {
    parts.push(`[${cur}]subtitles=${g.assFile}${g.fontsDir ? `:fontsdir=${g.fontsDir}` : ''}[vtxt]`)
    cur = 'vtxt'
  }
  parts.push(`[${cur}]format=yuv420p[vout]`)
  let audioMap: string
  if (g.hasAudio) {
    const a = ['asetpts=PTS-STARTPTS']
    if (speed !== 1) a.push(`atempo=${speed}`)
    if (g.loudnorm) a.push('loudnorm=I=-14:TP=-1.5:LRA=11')
    a.push('aresample=48000')
    parts.push(`[0:a]${a.join(',')}[aout]`)
    audioMap = '[aout]'
  } else {
    audioMap = `${g.silentAudioIndex ?? 1}:a`
  }
  return { filter: parts.join(';'), videoMap: '[vout]', audioMap }
}

export function encodeArgs(quality: CompressQuality, fast = false): string[] {
  const q = QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.seimbang
  return [
    '-c:v',
    'libx264',
    '-preset',
    fast ? 'veryfast' : q.preset,
    '-crf',
    String(q.crf),
    '-maxrate',
    `${q.maxrateK}k`,
    '-bufsize',
    `${q.maxrateK * 2}k`,
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'high',
    '-c:a',
    'aac',
    '-b:a',
    `${q.audioKbps}k`,
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart'
  ]
}
