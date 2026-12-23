// Ekspor katalog olahan, folder foto per SKU, dan laporan perubahan. Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import { UserError } from '@shared/errors'
import { sanitizeFileName } from '@shared/filename'
import { writeSheet } from '../../core/sheet'
import { BUILTIN_EXPORT_TEMPLATES, CHANGE_HEADERS, buildChangeReport, buildExportRows, type ExportTemplate, type PriceHistoryRow, type SellerProjectData } from './model'

function ensureSheetExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.csv' || ext === '.xlsx') return filePath
  return `${filePath}.xlsx`
}

export function findExportTemplate(id: string, userTemplates: ExportTemplate[]): ExportTemplate {
  const t = [...BUILTIN_EXPORT_TEMPLATES, ...userTemplates].find((x) => x.id === id)
  if (!t) throw new UserError('Template ekspor tidak ditemukan.')
  return t
}

export function exportCatalog(data: Pick<SellerProjectData, 'products' | 'costs'>, template: ExportTemplate, filePath: string): string {
  if (!filePath) throw new UserError('Pilih lokasi file ekspor.')
  if (data.products.length === 0) throw new UserError('Katalog masih kosong.')
  const { headers, rows } = buildExportRows(data.products, template, data.costs)
  return writeSheet(ensureSheetExt(filePath), headers, rows, 'Katalog')
}

/** Salin foto hasil batch ke folder tujuan, satu subfolder per SKU. */
export function exportPhotoFolder(data: Pick<SellerProjectData, 'products'>, destDir: string): { dir: string; copied: number; skus: number; missing: string[] } {
  if (!destDir) throw new UserError('Pilih folder tujuan.')
  const withPhotos = data.products.filter((p) => p.hasilFoto && p.hasilFoto.length)
  if (withPhotos.length === 0) throw new UserError('Belum ada foto hasil. Jalankan batch foto dulu di tab Foto.')
  fs.mkdirSync(destDir, { recursive: true })
  let copied = 0
  let skus = 0
  const missing: string[] = []
  const usedDirs = new Set<string>()
  for (const p of withPhotos) {
    let sub = sanitizeFileName(p.sku || p.nama || 'tanpa-sku', 80)
    let k = 2
    while (usedDirs.has(sub.toLowerCase())) sub = `${sanitizeFileName(p.sku || 'tanpa-sku', 76)}_${k++}`
    usedDirs.add(sub.toLowerCase())
    const dir = path.join(destDir, sub)
    let any = false
    for (const f of p.hasilFoto ?? []) {
      if (!fs.existsSync(f)) {
        missing.push(`${p.sku}: ${path.basename(f)}`)
        continue
      }
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync(f, path.join(dir, path.basename(f)))
      copied++
      any = true
    }
    if (any) skus++
  }
  if (copied === 0) throw new UserError('File foto hasil tidak ditemukan lagi. Jalankan ulang batch foto.')
  return { dir: destDir, copied, skus, missing }
}

export function exportChangeReport(data: Pick<SellerProjectData, 'products' | 'baseline'>, filePath: string, history: PriceHistoryRow[] = []): { file: string; rows: number } {
  if (!filePath) throw new UserError('Pilih lokasi file laporan.')
  const rows: Record<string, unknown>[] = buildChangeReport(data).map((r) => ({ ...r }))
  for (const h of [...history].reverse()) {
    rows.push({
      SKU: h.sku,
      'Nama Produk': data.products.find((p) => p.sku === h.sku)?.nama ?? '',
      Jenis: `Riwayat harga (${new Date(h.createdAt).toLocaleString('id-ID')})${h.note ? ` — ${h.note}` : ''}`,
      Sebelum: h.before ?? '',
      Sesudah: h.after ?? ''
    })
  }
  const file = writeSheet(ensureSheetExt(filePath), CHANGE_HEADERS, rows, 'Perubahan')
  return { file, rows: rows.length }
}
