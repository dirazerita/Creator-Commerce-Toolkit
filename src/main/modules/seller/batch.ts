// Batch foto produk lewat antrean core/jobs (satu item = satu SKU) dan pratinjau sebelum-sesudah. Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import type { Job } from '@shared/types'
import { UserError } from '@shared/errors'
import { formatDateCompact } from '@shared/template'
import { slugify } from '@shared/filename'
import { createJob, registerRunner } from '../../core/jobs'
import { assertWithinLimit } from '../../core/license'
import { getSettings } from '../../core/settings'
import { runtime } from '../../core/runtime'
import { writeSheet } from '../../core/sheet'
import { effectiveDiscount, normalizePhotoOptions, type PhotoOptions, type PhotoPayload, type PreviewResult, type Product, type SellerProject } from './model'
import { processPhoto, processSkuPhotos, type PhotoFailure } from './photo'

interface ReportRow {
  SKU: string
  Foto: string
  Status: string
  Keterangan: string
}

const reports = new Map<string, ReportRow[]>()
const usedNames = new Map<string, Set<string>>()

function reportFor(jobId: string): ReportRow[] {
  let r = reports.get(jobId)
  if (!r) reports.set(jobId, (r = []))
  return r
}

export function registerSellerRunner(): void {
  registerRunner('seller', {
    concurrency: () => 4,
    beforeJob: async (job, log) => {
      const opts = job.options as PhotoOptions
      if (opts.watermark.enabled && opts.watermark.mode === 'logo' && opts.watermark.logoPath && !fs.existsSync(opts.watermark.logoPath)) {
        throw new UserError('File logo watermark tidak ditemukan. Pilih ulang logo toko.')
      }
      usedNames.set(job.id, new Set())
      log(`Ukuran ${opts.preset === 'custom' ? `${opts.width}×${opts.height}` : `${opts.preset}×${opts.preset}`}, mode ${opts.fit}, format ${opts.format.toUpperCase()} kualitas ${opts.quality}.`)
    },
    runItem: async (ctx) => {
      const payload = ctx.item.payload as PhotoPayload
      const opts = ctx.job.options as PhotoOptions
      const res = await processSkuPhotos(payload, opts, ctx.job.outputDir, { signal: ctx.signal, progress: ctx.progress, used: usedNames.get(ctx.job.id) })
      const rep = reportFor(ctx.job.id)
      for (const o of res.outputs) rep.push({ SKU: payload.sku, Foto: path.basename(o), Status: 'Berhasil', Keterangan: o })
      for (const f of res.failures) {
        rep.push({ SKU: f.sku, Foto: f.photo === '-' ? '-' : path.basename(f.photo), Status: 'Gagal', Keterangan: f.error })
        ctx.log(`foto gagal: ${f.photo === '-' ? '' : `${path.basename(f.photo)} — `}${f.error}`)
      }
      if (res.failures.length) throw new UserError(failureMessage(res.failures, payload.photos.length))
      return res.outputs
    },
    afterJob: async (job, log) => {
      const rows = reports.get(job.id) ?? []
      reports.delete(job.id)
      usedNames.delete(job.id)
      if (rows.length === 0) return
      const time = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
      const file = path.join(job.outputDir, `laporan-foto-${formatDateCompact()}-${time}.csv`)
      try {
        writeSheet(file, ['SKU', 'Foto', 'Status', 'Keterangan'], rows as unknown as Record<string, unknown>[])
        const failed = rows.filter((r) => r.Status === 'Gagal').length
        log(`Laporan foto disimpan: ${path.basename(file)} (${failed} foto gagal).`)
      } catch (err) {
        log(`Laporan foto tidak bisa disimpan: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  })
}

function failureMessage(failures: PhotoFailure[], total: number): string {
  if (failures.length === 1 && failures[0].photo === '-') return failures[0].error
  const first = failures[0]
  const name = first.photo === '-' ? '' : `${path.basename(first.photo)}: `
  return `${failures.length} dari ${total} foto gagal (${name}${first.error})${failures.length > 1 ? ' — lihat laporan foto.' : ''}`
}

export function payloadFor(p: Product): PhotoPayload {
  const d = effectiveDiscount(p)
  return { productId: p.id, sku: p.sku, nama: p.nama, photos: p.foto, discount: d > 0 ? Math.round(d) : null }
}

export function defaultPhotoOutputDir(projectName: string): string {
  const d = new Date()
  const stamp = `${formatDateCompact(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
  return path.join(getSettings().outputDir, 'Foto Produk', `${slugify(projectName, 40)}_${stamp}`)
}

export interface StartBatchRequest {
  project: SellerProject
  options?: PhotoOptions
  productIds?: string[] | null
  outputDir?: string
}

/** Mulai batch foto. Satu item pekerjaan = satu SKU (semua fotonya). */
export function startPhotoBatch(req: StartBatchRequest): Job {
  const { project } = req
  const opts = normalizePhotoOptions(req.options ?? project.data.photo)
  validatePhotoOptions(opts)
  assertWithinLimit('skuPerProject', project.data.products.length)
  const sel = req.productIds && req.productIds.length ? new Set(req.productIds) : null
  const products = project.data.products.filter((p) => (!sel || sel.has(p.id)) && p.foto.length > 0)
  if (products.length === 0) throw new UserError('Tidak ada SKU dengan foto yang ditemukan. Periksa kolom foto dan folder foto di tab Katalog.')
  const outputDir = req.outputDir?.trim() || defaultPhotoOutputDir(project.name)
  return createJob({
    module: 'seller',
    name: `Foto produk — ${project.name} (${products.length} SKU)`,
    outputDir,
    options: opts,
    items: products.map((p) => ({ label: `${p.sku || '(tanpa SKU)'} — ${p.nama || 'tanpa nama'} · ${p.foto.length} foto`, payload: payloadFor(p) }))
  })
}

export function validatePhotoOptions(opts: PhotoOptions): void {
  if (opts.watermark.enabled && opts.watermark.mode === 'logo' && !opts.watermark.logoPath) throw new UserError('Watermark logo aktif tetapi file logo belum dipilih.')
  if (opts.watermark.enabled && opts.watermark.mode === 'teks' && !opts.watermark.text.trim()) throw new UserError('Watermark teks aktif tetapi teksnya masih kosong.')
}

/** Proses satu foto ke folder sementara untuk pratinjau sebelum-sesudah. */
export async function previewPhoto(photo: string, options: PhotoOptions, discount: number | null): Promise<PreviewResult> {
  if (!photo) throw new UserError('Pilih foto untuk pratinjau.')
  if (!fs.existsSync(photo)) throw new UserError('Foto tidak ditemukan. Mungkin sudah dipindah atau dihapus.')
  const opts = normalizePhotoOptions(options)
  validatePhotoOptions(opts)
  const dir = path.join(runtime().tempDir, 'seller-preview')
  fs.mkdirSync(dir, { recursive: true })
  // Bersihkan pratinjau lama (lebih dari 20 file).
  try {
    const old = fs
      .readdirSync(dir)
      .map((f) => path.join(dir, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    for (const f of old.slice(20)) fs.rmSync(f, { force: true })
  } catch {
    /* abaikan */
  }
  const out = path.join(dir, `pratinjau-${Date.now()}.${opts.format === 'webp' ? 'webp' : 'jpg'}`)
  const r = await processPhoto(photo, out, opts, { discount })
  return { before: photo, after: r.output, width: r.width, height: r.height, bytes: r.bytes, beforeBytes: fs.statSync(photo).size }
}
