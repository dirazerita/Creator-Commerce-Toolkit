// Penyimpanan proyek katalog seller, konfigurasi, backup katalog, dan riwayat harga. Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { UserError } from '@shared/errors'
import { all, deleteProject, kvGet, kvSet, listProjects, loadProject, run, saveProject } from '../../core/db'
import { runtime } from '../../core/runtime'
import {
  makeBaseline,
  newProjectData,
  normalizeConfig,
  normalizePhotoOptions,
  type BackupMeta,
  type CampaignChange,
  type PriceHistoryRow,
  type Product,
  type SellerConfig,
  type SellerProject,
  type SellerProjectData,
  type SellerProjectMeta
} from './model'

const MODULE = 'seller'
const CONFIG_KEY = 'seller:config'
const MAX_BACKUPS = 30

// ---- Konfigurasi ----

export function getConfig(): SellerConfig {
  return normalizeConfig(kvGet<Partial<SellerConfig> | null>(CONFIG_KEY, null))
}

export function saveConfig(patch: Partial<SellerConfig>): SellerConfig {
  const next = normalizeConfig({ ...getConfig(), ...patch })
  kvSet(CONFIG_KEY, next)
  return next
}

// ---- Proyek ----

function normalizeData(d: Partial<SellerProjectData> | null | undefined): SellerProjectData {
  const base = newProjectData(getConfig())
  const x = d ?? {}
  return {
    ...base,
    ...x,
    costs: { ...base.costs, ...(x.costs ?? {}) },
    photo: normalizePhotoOptions(x.photo),
    products: Array.isArray(x.products) ? x.products : [],
    baseline: x.baseline ?? {},
    backups: Array.isArray(x.backups) ? x.backups : [],
    titleLimits: x.titleLimits ?? base.titleLimits,
    forbiddenWords: Array.isArray(x.forbiddenWords) ? x.forbiddenWords : [],
    extraColumns: Array.isArray(x.extraColumns) ? x.extraColumns : []
  }
}

export function listSellerProjects(): SellerProjectMeta[] {
  return listProjects(MODULE).map((m) => {
    let skuCount = 0
    try {
      skuCount = loadProject<SellerProjectData>(m.id)?.data.products?.length ?? 0
    } catch {
      /* abaikan */
    }
    return { id: m.id, name: m.name, createdAt: m.createdAt, updatedAt: m.updatedAt, skuCount }
  })
}

export function getProject(id: string): SellerProject {
  const row = loadProject<SellerProjectData>(id)
  if (!row || row.module !== MODULE) throw new UserError('Proyek katalog tidak ditemukan. Mungkin sudah dihapus.')
  return { id: row.id, name: row.name, data: normalizeData(row.data), createdAt: row.createdAt, updatedAt: row.updatedAt }
}

export function putProject(p: { id?: string; name: string; data: SellerProjectData }): SellerProject {
  const name = (p.name ?? '').trim()
  if (!name) throw new UserError('Nama proyek wajib diisi.')
  if (!p.data || !Array.isArray(p.data.products)) throw new UserError('Data proyek tidak valid.')
  const id = p.id || randomUUID()
  // lastBackup disimpan apa adanya; produk dipastikan berupa array.
  const row = saveProject({ id, module: MODULE, name: name.slice(0, 120), data: normalizeData(p.data) })
  return { id: row.id, name: row.name, data: row.data, createdAt: row.createdAt, updatedAt: row.updatedAt }
}

export function createEmptyProject(name: string): SellerProject {
  return putProject({ name, data: newProjectData(getConfig()) })
}

export function renameSellerProject(id: string, name: string): SellerProject {
  const p = getProject(id)
  return putProject({ ...p, name })
}

export function deleteSellerProject(id: string): void {
  deleteProject(id)
  run('DELETE FROM price_history WHERE project_id = ?', [id])
  try {
    fs.rmSync(backupDir(id), { recursive: true, force: true })
  } catch {
    /* abaikan */
  }
}

/** Buat data proyek baru dari hasil impor (baseline dicatat untuk laporan perubahan). */
export function dataFromImport(
  base: SellerProjectData | null,
  imp: { products: Product[]; extraColumns: { key: string; header: string }[]; sheetName: string; photoDir: string },
  extra: { sourceFile: string; mapping: SellerProjectData['mapping'] }
): SellerProjectData {
  const d = base ?? newProjectData(getConfig())
  return {
    ...d,
    sourceFile: extra.sourceFile,
    sheetName: imp.sheetName,
    mapping: extra.mapping,
    photoDir: imp.photoDir,
    extraColumns: imp.extraColumns,
    products: imp.products,
    baseline: makeBaseline(imp.products)
  }
}

// ---- Backup katalog ----

export function backupDir(projectId: string): string {
  return path.join(runtime().userDataDir, 'seller-backups', projectId.replace(/[^a-zA-Z0-9-]/g, ''))
}

interface BackupFile {
  format: 'creator-commerce-toolkit/seller-backup'
  version: 1
  projectId: string
  projectName: string
  createdAt: string
  reason: string
  products: Product[]
}

/** Simpan salinan katalog sebelum perubahan massal: file JSON di folder backup + salinan terakhir di data proyek. */
export function backupProject(project: SellerProject, reason: string): SellerProject {
  const dir = backupDir(project.id)
  fs.mkdirSync(dir, { recursive: true })
  const now = Date.now()
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-')
  const file = path.join(dir, `backup-${stamp}.json`)
  const content: BackupFile = {
    format: 'creator-commerce-toolkit/seller-backup',
    version: 1,
    projectId: project.id,
    projectName: project.name,
    createdAt: new Date(now).toISOString(),
    reason,
    products: project.data.products
  }
  fs.writeFileSync(file, JSON.stringify(content), 'utf8')
  const meta: BackupMeta = { id: randomUUID(), createdAt: now, reason, file, count: project.data.products.length }
  const backups = [meta, ...project.data.backups.filter((b) => fs.existsSync(b.file))]
  for (const old of backups.slice(MAX_BACKUPS)) {
    try {
      fs.rmSync(old.file, { force: true })
    } catch {
      /* abaikan */
    }
  }
  return {
    ...project,
    data: { ...project.data, backups: backups.slice(0, MAX_BACKUPS), lastBackup: { meta, products: project.data.products } }
  }
}

function readBackupFile(file: string): BackupFile {
  let data: BackupFile
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8')) as BackupFile
  } catch {
    throw new UserError('File backup tidak bisa dibaca atau bukan JSON yang valid.')
  }
  if (data?.format !== 'creator-commerce-toolkit/seller-backup' || !Array.isArray(data.products)) {
    throw new UserError('File ini bukan backup katalog Creator Commerce Toolkit.')
  }
  return data
}

/** Pulihkan katalog dari backup. Katalog saat ini dibackup dulu agar bisa dibatalkan. */
export function restoreBackup(project: SellerProject, backupId: string): SellerProject {
  const meta = project.data.backups.find((b) => b.id === backupId)
  let products: Product[]
  if (meta && fs.existsSync(meta.file)) products = readBackupFile(meta.file).products
  else if (project.data.lastBackup?.meta.id === backupId) products = project.data.lastBackup.products
  else throw new UserError('File backup tidak ditemukan. Mungkin sudah dihapus.')
  const backed = backupProject(project, `Sebelum dipulihkan dari backup ${new Date(meta?.createdAt ?? Date.now()).toLocaleString('id-ID')}`)
  return putProject({ ...backed, data: { ...backed.data, products } })
}

export function restoreBackupFile(project: SellerProject, file: string): SellerProject {
  const data = readBackupFile(file)
  const backed = backupProject(project, `Sebelum dipulihkan dari file ${path.basename(file)}`)
  return putProject({ ...backed, data: { ...backed.data, products: data.products } })
}

// ---- Riwayat harga ----

export function recordPriceHistory(projectId: string, changes: CampaignChange[], note: string): void {
  const now = Date.now()
  for (const c of changes) {
    run('INSERT INTO price_history(project_id, sku, before_price, after_price, note, created_at) VALUES(?,?,?,?,?,?)', [projectId, c.sku, c.before, c.after, note, now])
  }
}

export function listPriceHistory(projectId: string, limit = 1000): PriceHistoryRow[] {
  return all<{ id: number; sku: string; before_price: number | null; after_price: number | null; note: string | null; created_at: number }>(
    'SELECT id, sku, before_price, after_price, note, created_at FROM price_history WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [projectId, limit]
  ).map((r) => ({ id: r.id, sku: r.sku, before: r.before_price, after: r.after_price, note: r.note ?? '', createdAt: r.created_at }))
}

export function clearPriceHistory(projectId: string): void {
  run('DELETE FROM price_history WHERE project_id = ?', [projectId])
}
