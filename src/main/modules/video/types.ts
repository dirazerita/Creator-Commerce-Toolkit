// Tipe & nilai bawaan Modul 1 — Batch Video Affiliate Studio.
// File ini murni (tanpa Node/Electron) sehingga juga dipakai renderer lewat `import type`/impor nilai.
import type { CompressQuality, ProbeInfo } from '@shared/types'
import { DEFAULT_ACCOUNT_STYLE, DEFAULT_HOOK_STYLE, DEFAULT_SUB_STYLE, type TextStyle } from '@shared/ass'

export type CropMode = 'tengah' | 'manual' | 'blur'
export type ThumbMode = 'tanpa' | 'awal' | 'tengah' | 'akhir' | 'detik'
export type LogoPosition = 'kiri-atas' | 'tengah-atas' | 'kanan-atas' | 'kiri-bawah' | 'tengah-bawah' | 'kanan-bawah'

export interface Product {
  id: string
  nama: string
  harga: string
  komisi: string
  link: string
  toko: string
  sku: string
}

/** Pemetaan kolom file produk ke field produk (nilai = nama header, kosong = tidak dipakai). */
export interface ProductColumnMap {
  nama: string
  harga: string
  komisi: string
  link: string
  toko: string
  sku: string
}

export interface VideoSettings {
  /** Preset platform yang diekspor (id dari PLATFORM_PRESETS). */
  presets: string[]
  crop: {
    mode: CropMode
    /** Posisi crop manual, 0 = kiri/atas, 50 = tengah, 100 = kanan/bawah. */
    offsetX: number
    offsetY: number
    /** Kekuatan blur latar (1-100). */
    blurStrength: number
  }
  hook: {
    enabled: boolean
    /** Satu baris = satu hook, dirotasi per video. Boleh berisi variabel template. */
    template: string
    style: TextStyle
    /** Lama hook tampil (detik). 0 = sepanjang video. */
    durationSec: number
  }
  account: {
    enabled: boolean
    text: string
    style: TextStyle
  }
  logo: {
    enabled: boolean
    path: string
    position: LogoPosition
    /** Lebar logo dalam persen lebar video. */
    sizePercent: number
    /** 0..1 */
    opacity: number
  }
  subtitle: {
    enabled: boolean
    /** Folder berisi SRT. Kosong = cari SRT bernama sama di samping video. */
    srtFolder: string
    style: TextStyle
  }
  quality: CompressQuality
  loudnorm: boolean
  trimStart: number
  trimEnd: number
  speed: number
  thumbnail: { mode: ThumbMode; second: number }
  renamePattern: string
  caption: {
    enabled: boolean
    template: string
    hashtagTemplate: string
    includePresetHashtags: boolean
    autoDisclosure: boolean
    disclosureText: string
  }
  checklist: boolean
}

export interface VideoInput {
  path: string
  productId?: string
}

/** Data satu item pekerjaan (satu video sumber). Disimpan di Job agar bisa diulang. */
export interface VideoItemPayload {
  path: string
  /** Nomor urut di batch (mulai 1) untuk {nomor} dan rotasi hook. */
  index: number
  product?: Product
}

export interface VideoJobOptions {
  settings: VideoSettings
  dateStamp: string
}

export interface StartBatchRequest {
  videos: VideoInput[]
  products: Product[]
  settings: VideoSettings
  /** Folder induk hasil. Kosong = folder hasil di Pengaturan. Subfolder batch bertanggal dibuat otomatis. */
  outputDir?: string
}

export interface PreviewFrameRequest {
  path: string
  time: number
  presetId: string
  crop: VideoSettings['crop']
}

export interface RenderPreviewRequest {
  path: string
  presetId: string
  settings: VideoSettings
  product?: Product
  index: number
  seconds?: number
}

export interface ProbedVideo extends ProbeInfo {
  /** SRT yang cocok (bila ditemukan). */
  srtPath?: string
}

export const DEFAULT_DISCLOSURE = 'Konten ini mengandung link affiliate. Aku bisa dapat komisi bila kamu membeli lewat link ini. #affiliate'

export const DEFAULT_RENAME_PATTERN = '{tanggal}_{produk}_{platform}_{nomor}'

export const DEFAULT_HOOK_TEMPLATE = [
  'Jangan beli {nama_produk|ini} sebelum nonton sampai habis!',
  'Harganya cuma {harga|segini}, serius?',
  'Barang kecil tapi kepakai banget',
  'Yang ini lagi banyak dicari'
].join('\n')

export const DEFAULT_CAPTION_TEMPLATE = [
  '{nama_produk} cuma {harga|harga terjangkau}! 🔥',
  '',
  'Cek detailnya di keranjang/link ya.',
  '🛒 {link|Link ada di keranjang kuning}'
].join('\n')

export function defaultVideoSettings(): VideoSettings {
  return {
    presets: ['tiktok'],
    crop: { mode: 'blur', offsetX: 50, offsetY: 50, blurStrength: 40 },
    hook: { enabled: true, template: DEFAULT_HOOK_TEMPLATE, style: { ...DEFAULT_HOOK_STYLE }, durationSec: 0 },
    account: { enabled: false, text: '@akuntoko', style: { ...DEFAULT_ACCOUNT_STYLE } },
    logo: { enabled: false, path: '', position: 'kanan-atas', sizePercent: 18, opacity: 0.9 },
    subtitle: { enabled: false, srtFolder: '', style: { ...DEFAULT_SUB_STYLE } },
    quality: 'seimbang',
    loudnorm: true,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    thumbnail: { mode: 'awal', second: 1 },
    renamePattern: DEFAULT_RENAME_PATTERN,
    caption: {
      enabled: true,
      template: DEFAULT_CAPTION_TEMPLATE,
      hashtagTemplate: '#affiliate #rekomendasi #racun',
      includePresetHashtags: true,
      autoDisclosure: true,
      disclosureText: DEFAULT_DISCLOSURE
    },
    checklist: true
  }
}

/** Gabungkan pengaturan tersimpan (mungkin versi lama/tidak lengkap) dengan nilai bawaan. */
export function mergeVideoSettings(saved: unknown): VideoSettings {
  const d = defaultVideoSettings()
  if (!saved || typeof saved !== 'object') return d
  const s = saved as Partial<VideoSettings>
  return {
    ...d,
    ...s,
    presets: Array.isArray(s.presets) && s.presets.length ? s.presets.filter((x) => typeof x === 'string') : d.presets,
    crop: { ...d.crop, ...(s.crop ?? {}) },
    hook: { ...d.hook, ...(s.hook ?? {}), style: { ...d.hook.style, ...(s.hook?.style ?? {}) } },
    account: { ...d.account, ...(s.account ?? {}), style: { ...d.account.style, ...(s.account?.style ?? {}) } },
    logo: { ...d.logo, ...(s.logo ?? {}) },
    subtitle: { ...d.subtitle, ...(s.subtitle ?? {}), style: { ...d.subtitle.style, ...(s.subtitle?.style ?? {}) } },
    thumbnail: { ...d.thumbnail, ...(s.thumbnail ?? {}) },
    caption: { ...d.caption, ...(s.caption ?? {}) }
  }
}
