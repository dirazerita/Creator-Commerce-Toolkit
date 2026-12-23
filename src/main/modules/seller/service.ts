// Operasi tingkat proyek yang dipanggil handler IPC (dan tes). Tidak mengimpor electron.
import fs from 'node:fs'
import type { Job } from '@shared/types'
import { UserError } from '@shared/errors'
import { getJob } from '../../core/jobs'
import { assertWithinLimit } from '../../core/license'
import { importCatalogFile, recheckPhotos } from './catalog'
import { exportCatalog, exportChangeReport, exportPhotoFolder, findExportTemplate } from './export'
import { applyBulk, applyCampaign, BULK_LABEL, type BulkOp, type ExportTemplate, type ImportRequest, type PhotoPayload, type SellerProject } from './model'
import { backupProject, dataFromImport, getConfig, getProject, listPriceHistory, putProject, recordPriceHistory } from './project'

export function importToProject(req: ImportRequest): SellerProject {
  if (!req.filePath) throw new UserError('Pilih file katalog Excel/CSV.')
  const imp = importCatalogFile(req.filePath, req.mapping, { sheetName: req.sheetName, photoDir: req.photoDir })
  const fileName = req.filePath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? 'Katalog'
  if (req.projectId) {
    const existing = backupProject(getProject(req.projectId), 'Sebelum impor ulang katalog')
    const data = dataFromImport(existing.data, imp, { sourceFile: req.filePath, mapping: req.mapping })
    return putProject({ id: existing.id, name: req.name?.trim() || existing.name, data })
  }
  const data = dataFromImport(null, imp, { sourceFile: req.filePath, mapping: req.mapping })
  return putProject({ name: req.name?.trim() || fileName, data })
}

export function recheckProjectPhotos(project: SellerProject, photoDir?: string): SellerProject {
  const dir = photoDir ?? project.data.photoDir
  if (dir && !fs.existsSync(dir)) throw new UserError('Folder foto tidak ditemukan.')
  const products = recheckPhotos(project.data.products, dir, project.data.sourceFile)
  return putProject({ ...project, data: { ...project.data, photoDir: dir, products } })
}

/** Edit massal dengan backup otomatis sebelum perubahan. */
export function bulkEdit(project: SellerProject, op: BulkOp, ids?: string[] | null): { project: SellerProject; changed: number } {
  const r = applyBulk(project.data.products, op, ids, { storeName: project.data.storeName })
  if (r.changed === 0) return { project: putProject(project), changed: 0 }
  const scope = ids && ids.length ? `${ids.length} SKU terpilih` : 'semua SKU'
  const backed = backupProject(project, `Sebelum: ${BULK_LABEL[op.type]} (${scope})`)
  const next = putProject({ ...backed, data: { ...backed.data, products: r.products } })
  return { project: next, changed: r.changed }
}

export interface CampaignRequest {
  ids?: string[] | null
  mode: 'set' | 'reset'
  diskon?: number
  rounding?: number
  note?: string
}

/** Terapkan/hapus diskon campaign, simpan backup dan riwayat harga sebelum-sesudah. */
export function applyCampaignToProject(project: SellerProject, req: CampaignRequest): { project: SellerProject; changed: number } {
  if (req.mode === 'set' && !(Number(req.diskon) > 0)) throw new UserError('Isi diskon campaign lebih dari 0%.')
  const r = applyCampaign(project.data.products, req)
  if (r.changes.length === 0) return { project: putProject(project), changed: 0 }
  const note = req.note?.trim() || (req.mode === 'set' ? `Campaign diskon ${req.diskon}%` : 'Kembali ke harga normal')
  const backed = backupProject(project, `Sebelum: ${note}`)
  const next = putProject({ ...backed, data: { ...backed.data, products: r.products } })
  recordPriceHistory(project.id, r.changes, note)
  return { project: next, changed: r.changes.length }
}

/** Catat foto hasil batch ke produk (berdasarkan item yang berhasil). */
export function applyBatchResult(project: SellerProject, jobOrId: Job | string): { project: SellerProject; updated: number } {
  const job = typeof jobOrId === 'string' ? getJob(jobOrId) : jobOrId
  if (!job) throw new UserError('Pekerjaan foto tidak ditemukan.')
  const byId = new Map<string, string[]>()
  for (const item of job.items) {
    if (item.status !== 'berhasil') continue
    const p = item.payload as PhotoPayload
    if (p?.productId) byId.set(p.productId, item.outputs)
  }
  let updated = 0
  const products = project.data.products.map((p) => {
    const out = byId.get(p.id)
    if (!out) return p
    updated++
    return { ...p, hasilFoto: out }
  })
  const next = putProject({ ...project, data: { ...project.data, products, lastPhotoJobId: job.id, photoOutputDir: job.outputDir } })
  return { project: next, updated }
}

function resolveTemplate(t: string | ExportTemplate): ExportTemplate {
  if (typeof t === 'string') return findExportTemplate(t, getConfig().exportTemplates)
  if (!t || !Array.isArray(t.columns) || t.columns.length === 0) throw new UserError('Template ekspor belum punya kolom.')
  return t
}

export function exportProjectCatalog(project: SellerProject, template: string | ExportTemplate, filePath: string): string {
  assertWithinLimit('skuPerProject', project.data.products.length)
  return exportCatalog(project.data, resolveTemplate(template), filePath)
}

export function exportProjectPhotos(project: SellerProject, destDir: string): ReturnType<typeof exportPhotoFolder> {
  assertWithinLimit('skuPerProject', project.data.products.length)
  return exportPhotoFolder(project.data, destDir)
}

export function exportProjectChanges(project: SellerProject, filePath: string): { file: string; rows: number } {
  assertWithinLimit('skuPerProject', project.data.products.length)
  return exportChangeReport(project.data, filePath, listPriceHistory(project.id))
}
