// Tipe data yang dipakai bersama oleh main process, preload, dan renderer.

export type ModuleId = 'video' | 'clipper' | 'seller'
export type Plan = 'gratis' | 'pro' | 'studio'

export type ItemStatus = 'menunggu' | 'proses' | 'berhasil' | 'gagal' | 'dibatalkan'
export type JobStatus = 'menunggu' | 'proses' | 'selesai' | 'dibatalkan'

export interface JobItem {
  id: string
  label: string
  status: ItemStatus
  progress: number // 0..1
  error?: string
  outputs: string[]
  startedAt?: number
  finishedAt?: number
  /** Data yang dibutuhkan untuk memproses item (disimpan agar bisa diulang). */
  payload: unknown
}

export interface Job {
  id: string
  module: ModuleId
  name: string
  status: JobStatus
  items: JobItem[]
  createdAt: number
  startedAt?: number
  finishedAt?: number
  outputDir: string
  /** Opsi bersama untuk semua item dalam pekerjaan ini. */
  options: unknown
  log: string[]
  progress: number
  etaSeconds?: number
  /** Jumlah satuan hasil (video, klip, SKU) untuk statistik beranda. */
  units?: number
}

export interface JobSummary {
  id: string
  module: ModuleId
  name: string
  status: JobStatus
  total: number
  ok: number
  failed: number
  cancelled: number
  createdAt: number
  finishedAt?: number
  outputDir: string
}

export type CompressQuality = 'tinggi' | 'seimbang' | 'kecil'
export type WhisperModelSize = 'kecil' | 'sedang' | 'besar'

export interface Settings {
  outputDir: string
  defaultQuality: CompressQuality
  whisperModel: WhisperModelSize
  whisperBinaryPath: string
  uiLanguage: 'id'
  autoCheckUpdate: boolean
  anonymousErrorReport: boolean
  errorReportUrl: string
  licenseServerUrl: string
  updateManifestUrl: string
  videoConcurrency: number
  lastSeenVersion: string
}

export type TemplateType = 'hook' | 'caption' | 'judul_klip' | 'judul_produk' | 'deskripsi' | 'hashtag'

export interface Template {
  id: string
  type: TemplateType
  name: string
  content: string
  builtin: boolean
  premium: boolean
  createdAt: number
  updatedAt: number
}

export interface LicensePayload {
  v: 1
  code: string
  plan: Exclude<Plan, 'gratis'>
  deviceId: string
  maxDevices: number
  issuedAt: string // ISO
  updatesUntil: string // ISO
  name?: string
}

export interface LicenseState {
  plan: Plan
  active: boolean
  code?: string
  deviceId: string
  updatesUntil?: string
  updatesExpired: boolean
  updatesDaysLeft?: number
  maxDevices: number
  name?: string
  message?: string
}

export interface FreeLimits {
  videoPerBatch: number
  clipsPerVideo: number
  skuPerProject: number
}

export interface ProbeInfo {
  path: string
  name: string
  size: number
  duration: number
  width: number
  height: number
  rotation: number
  fps: number
  hasAudio: boolean
  videoCodec?: string
  ok: boolean
  error?: string
}

export interface AppStatus {
  version: string
  ffmpeg: { ok: boolean; path: string; version?: string; error?: string }
  ffprobe: { ok: boolean; path: string; error?: string }
  whisper: { ok: boolean; path: string; error?: string }
  whisperModel: { size: WhisperModelSize; ok: boolean; path: string; sizeMb: number }
  license: LicenseState
  limits: FreeLimits
  stats: { videos: number; clips: number; skus: number }
  recentJobs: JobSummary[]
  isPackaged: boolean
}

export interface IpcOk<T> {
  ok: true
  data: T
}
export interface IpcErr {
  ok: false
  error: string
}
export type IpcResult<T> = IpcOk<T> | IpcErr

export interface UpdateInfo {
  current: string
  latest?: string
  hasUpdate: boolean
  notes?: string
  url?: string
  message: string
}
