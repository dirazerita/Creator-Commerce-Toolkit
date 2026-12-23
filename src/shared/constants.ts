import type { CompressQuality, FreeLimits, Plan, TemplateType, WhisperModelSize } from './types'

export const APP_NAME = 'Creator Commerce Toolkit'

export const FREE_LIMITS: FreeLimits = {
  videoPerBatch: 5,
  clipsPerVideo: 3,
  skuPerProject: 20
}

export const PLAN_LABEL: Record<Plan, string> = {
  gratis: 'Gratis',
  pro: 'Pro',
  studio: 'Studio'
}

export const PLAN_DEVICES: Record<Plan, number> = { gratis: 1, pro: 1, studio: 3 }

/** Batas "tanpa batas wajar" untuk paket berbayar, sebagai pengaman memori. */
export const FAIR_USE_LIMIT = 5000

export interface PlatformPreset {
  id: string
  label: string
  width: number
  height: number
  ratio: string
  folder: string
  /** Area aman dalam persen tinggi/lebar yang tertutup UI platform. */
  safe: { top: number; bottom: number; left: number; right: number }
  captionLimit: number
  hashtagHint: string[]
}

export const PLATFORM_PRESETS: PlatformPreset[] = [
  {
    id: 'tiktok',
    label: 'TikTok 9:16',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    folder: 'TikTok',
    safe: { top: 0.1, bottom: 0.22, left: 0.05, right: 0.15 },
    captionLimit: 4000,
    hashtagHint: ['#tiktokshop', '#racuntiktok', '#affiliate']
  },
  {
    id: 'shopee',
    label: 'Shopee Video 9:16',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    folder: 'Shopee Video',
    safe: { top: 0.1, bottom: 0.22, left: 0.05, right: 0.15 },
    captionLimit: 150,
    hashtagHint: ['#shopeevideo', '#shopeeaffiliate', '#rekomendasi']
  },
  {
    id: 'reels',
    label: 'Facebook Reels 9:16',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    folder: 'Facebook Reels',
    safe: { top: 0.12, bottom: 0.25, left: 0.05, right: 0.15 },
    captionLimit: 2200,
    hashtagHint: ['#reels', '#fbpro', '#rekomendasi']
  },
  {
    id: 'shorts',
    label: 'YouTube Shorts 9:16',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    folder: 'YouTube Shorts',
    safe: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.15 },
    captionLimit: 100,
    hashtagHint: ['#shorts', '#review', '#rekomendasi']
  },
  {
    id: 'square',
    label: 'Persegi 1:1',
    width: 1080,
    height: 1080,
    ratio: '1:1',
    folder: 'Persegi 1x1',
    safe: { top: 0.06, bottom: 0.08, left: 0.05, right: 0.05 },
    captionLimit: 2200,
    hashtagHint: []
  },
  {
    id: 'landscape',
    label: 'Landscape 16:9',
    width: 1920,
    height: 1080,
    ratio: '16:9',
    folder: 'Landscape 16x9',
    safe: { top: 0.06, bottom: 0.1, left: 0.05, right: 0.05 },
    captionLimit: 5000,
    hashtagHint: []
  }
]

export function getPreset(id: string): PlatformPreset {
  return PLATFORM_PRESETS.find((p) => p.id === id) ?? PLATFORM_PRESETS[0]
}

export const QUALITY_PRESETS: Record<CompressQuality, { label: string; crf: number; preset: string; audioKbps: number; maxrateK: number }> = {
  tinggi: { label: 'Tinggi', crf: 19, preset: 'medium', audioKbps: 192, maxrateK: 12000 },
  seimbang: { label: 'Seimbang', crf: 23, preset: 'medium', audioKbps: 128, maxrateK: 6000 },
  kecil: { label: 'Ukuran kecil', crf: 28, preset: 'fast', audioKbps: 96, maxrateK: 3000 }
}

export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.mkv', '.webm']
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']
export const SHEET_EXTENSIONS = ['.csv', '.xlsx', '.xls']

export interface WhisperModelInfo {
  size: WhisperModelSize
  label: string
  file: string
  approxMb: number
  note: string
}

export const WHISPER_MODELS: WhisperModelInfo[] = [
  { size: 'kecil', label: 'Kecil (base)', file: 'ggml-base.bin', approxMb: 148, note: 'Cepat, akurasi cukup untuk audio jernih.' },
  { size: 'sedang', label: 'Sedang (small)', file: 'ggml-small.bin', approxMb: 488, note: 'Seimbang. Disarankan untuk Bahasa Indonesia.' },
  {
    size: 'besar',
    label: 'Besar (large-v3-turbo q5)',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    approxMb: 574,
    note: 'Paling akurat, butuh RAM 8 GB+ dan lebih lambat.'
  }
]

export const WHISPER_MODEL_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/'

export const TEMPLATE_TYPE_LABEL: Record<TemplateType, string> = {
  hook: 'Hook video',
  caption: 'Caption',
  judul_klip: 'Judul klip',
  judul_produk: 'Judul produk',
  deskripsi: 'Deskripsi produk',
  hashtag: 'Hashtag'
}

export interface TemplateVariable {
  key: string
  label: string
  example: string
}

export const TEMPLATE_VARIABLES: TemplateVariable[] = [
  { key: 'nama_produk', label: 'Nama produk', example: 'Serum Vitamin C 20ml' },
  { key: 'harga', label: 'Harga', example: 'Rp89.000' },
  { key: 'harga_coret', label: 'Harga coret', example: 'Rp129.000' },
  { key: 'diskon', label: 'Diskon', example: '30%' },
  { key: 'komisi', label: 'Komisi', example: '10%' },
  { key: 'toko', label: 'Toko', example: 'Glow Store' },
  { key: 'platform', label: 'Platform', example: 'TikTok' },
  { key: 'tanggal', label: 'Tanggal', example: '23 Desember 2026' },
  { key: 'link', label: 'Link affiliate', example: 'https://contoh.link/abc' },
  { key: 'sku', label: 'SKU', example: 'SRM-001' },
  { key: 'kategori', label: 'Kategori', example: 'Perawatan Wajah' },
  { key: 'varian', label: 'Varian', example: '20ml' },
  { key: 'berat', label: 'Berat', example: '100 gram' },
  { key: 'stok', label: 'Stok', example: '50' },
  { key: 'judul_klip', label: 'Judul klip', example: 'Cara cepat bikin konten' },
  { key: 'akun', label: 'Nama akun', example: '@glowstore' }
]

export const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
]

/** Batas karakter judul produk per marketplace. Bisa diubah pengguna. */
export const TITLE_LIMITS: Record<string, number> = {
  Shopee: 120,
  Tokopedia: 70,
  'TikTok Shop': 255,
  Lazada: 255
}

export const DISCLOSURE_KEYWORDS = ['#affiliate', '#ad', '#iklan', '#sponsored', 'link affiliate', 'komisi', 'tautan afiliasi', '#afiliasi']

export const UPDATE_REPO_API = 'https://api.github.com/repos/dirazerita/creator-commerce-toolkit/releases/latest'
