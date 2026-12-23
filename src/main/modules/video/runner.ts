// Registrasi runner antrean & pembuatan batch Modul Video. Tanpa electron agar bisa diuji di Node.
import fs from 'node:fs'
import path from 'node:path'
import type { Job } from '@shared/types'
import { PLATFORM_PRESETS, getPreset } from '@shared/constants'
import { UserError } from '@shared/errors'
import { formatDateCompact } from '@shared/template'
import { createJob, registerRunner } from '../../core/jobs'
import { assertWithinLimit } from '../../core/license'
import { getSettings } from '../../core/settings'
import { kvGet, kvSet } from '../../core/db'
import { writeSheet } from '../../core/sheet'
import { renderVideoItem, writeChecklists } from './render'
import { clampSpeed } from './logic'
import { mergeVideoSettings, type StartBatchRequest, type VideoItemPayload, type VideoJobOptions, type VideoSettings } from './types'

export const SETTINGS_KEY = 'video:presets'

export function loadVideoSettings(): VideoSettings {
  return mergeVideoSettings(kvGet<unknown>(SETTINGS_KEY, null))
}

export function saveVideoSettings(settings: VideoSettings): VideoSettings {
  const merged = mergeVideoSettings(settings)
  kvSet(SETTINGS_KEY, merged)
  return merged
}

export function registerVideoRunner(): void {
  registerRunner('video', {
    concurrency: () => getSettings().videoConcurrency,
    beforeJob: async (job, log) => {
      const opts = job.options as VideoJobOptions
      for (const id of opts.settings.presets) fs.mkdirSync(path.join(job.outputDir, getPreset(id).folder), { recursive: true })
      if (opts.settings.checklist) {
        writeChecklists(job.outputDir, opts.settings.presets)
        log('Checklist posting per platform dibuat.')
      }
      log(`Preset: ${opts.settings.presets.map((id) => getPreset(id).label).join(', ')}.`)
    },
    runItem: async (ctx) => {
      const r = await renderVideoItem(ctx.item.payload as VideoItemPayload, ctx.job.options as VideoJobOptions, ctx.job.outputDir, {
        signal: ctx.signal,
        progress: ctx.progress,
        log: ctx.log
      })
      return r.outputs
    },
    afterJob: async (job, log) => {
      try {
        writeBatchReport(job)
        log('Laporan batch disimpan (laporan-batch.csv).')
      } catch {
        log('Laporan batch tidak bisa disimpan.')
      }
    }
  })
}

const STATUS_LABEL: Record<string, string> = { berhasil: 'Berhasil', gagal: 'Gagal', dibatalkan: 'Dibatalkan', menunggu: 'Menunggu', proses: 'Proses' }

export function writeBatchReport(job: Job): string {
  const rows = job.items.map((item, i) => {
    const p = item.payload as VideoItemPayload
    return {
      No: i + 1,
      Video: p.path,
      Status: STATUS_LABEL[item.status] ?? item.status,
      Produk: p.product?.nama ?? '',
      'Jumlah file': item.outputs.length,
      'File hasil': item.outputs.filter((o) => o.endsWith('.mp4')).map((o) => path.relative(job.outputDir, o)).join(' | '),
      Keterangan: item.error ?? ''
    }
  })
  return writeSheet(path.join(job.outputDir, 'laporan-batch.csv'), ['No', 'Video', 'Status', 'Produk', 'Jumlah file', 'File hasil', 'Keterangan'], rows)
}

function batchFolderName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `Batch Video ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}${p(date.getMinutes())}`
}

/** Validasi pengaturan sebelum batch. Melempar UserError berbahasa Indonesia. */
export function validateSettings(s: VideoSettings): void {
  const ids = new Set(PLATFORM_PRESETS.map((p) => p.id))
  if (!s.presets.length) throw new UserError('Pilih minimal satu preset platform.')
  if (s.presets.some((id) => !ids.has(id))) throw new UserError('Ada preset platform yang tidak dikenal.')
  if (s.logo.enabled && (!s.logo.path || !fs.existsSync(s.logo.path))) throw new UserError('File logo tidak ditemukan. Pilih ulang logo atau matikan logo.')
  if (s.subtitle.enabled && s.subtitle.srtFolder && !fs.existsSync(s.subtitle.srtFolder)) throw new UserError('Folder SRT tidak ditemukan.')
  if (s.trimStart < 0 || s.trimEnd < 0) throw new UserError('Potong awal/akhir tidak boleh negatif.')
  if (clampSpeed(s.speed) !== Math.round(Number(s.speed) * 100) / 100) throw new UserError('Kecepatan harus antara 0,5x dan 2x.')
}

export function startVideoBatch(req: StartBatchRequest): Job {
  const videos = (req.videos ?? []).filter((v) => v && v.path)
  if (videos.length === 0) throw new UserError('Belum ada video yang dipilih untuk diproses.')
  if (!Array.isArray(req.settings?.presets) || req.settings.presets.length === 0) throw new UserError('Pilih minimal satu preset platform.')
  const settings = mergeVideoSettings(req.settings)
  settings.presets = [...new Set(settings.presets)]
  validateSettings(settings)
  assertWithinLimit('videoPerBatch', videos.length)
  for (const v of videos) if (!fs.existsSync(v.path)) throw new UserError(`Video tidak ditemukan: ${path.basename(v.path)}`)
  saveVideoSettings(settings)

  const root = (req.outputDir || '').trim() || getSettings().outputDir
  let outputDir = path.join(root, batchFolderName())
  for (let i = 2; fs.existsSync(outputDir); i++) outputDir = path.join(root, `${batchFolderName()} (${i})`)

  const products = new Map((req.products ?? []).map((p) => [p.id, p]))
  const options: VideoJobOptions = { settings, dateStamp: formatDateCompact() }
  const items = videos.map((v, i) => {
    const payload: VideoItemPayload = { path: v.path, index: i + 1, product: v.productId ? products.get(v.productId) : undefined }
    return { label: path.basename(v.path), payload }
  })
  return createJob({ module: 'video', name: `Batch video — ${videos.length} video × ${settings.presets.length} platform`, outputDir, options, items })
}
