// Registrasi modul Seller Listing & Promo Batch Studio: runner batch foto + handler IPC 'seller:*'.
import fs from 'node:fs'
import { dialog, BrowserWindow } from 'electron'
import { handle } from '../../core/ipc'
import { UserError } from '@shared/errors'
import { createSampleCatalog, inspectSheet } from './catalog'
import { previewPhoto, registerSellerRunner, startPhotoBatch, type StartBatchRequest } from './batch'
import {
  backupDir,
  clearPriceHistory,
  createEmptyProject,
  deleteSellerProject,
  getConfig,
  getProject,
  listPriceHistory,
  listSellerProjects,
  putProject,
  renameSellerProject,
  restoreBackup,
  restoreBackupFile,
  saveConfig
} from './project'
import {
  applyBatchResult,
  applyCampaignToProject,
  bulkEdit,
  exportProjectCatalog,
  exportProjectChanges,
  exportProjectPhotos,
  importToProject,
  recheckProjectPhotos,
  type CampaignRequest
} from './service'
import type { BulkOp, ExportTemplate, ImportRequest, PhotoOptions, SellerConfig, SellerProject } from './model'

function requireProject(p: SellerProject | undefined): SellerProject {
  if (!p || !p.id || !p.data) throw new UserError('Proyek belum dibuka.')
  return p
}

export function registerSellerModule(): void {
  registerSellerRunner()

  // ---- Proyek ----
  handle('seller:listProjects', () => listSellerProjects())
  handle('seller:loadProject', (id: string) => getProject(id))
  handle('seller:createProject', (name: string) => createEmptyProject(name))
  handle('seller:saveProject', (project: SellerProject) => putProject(requireProject(project)))
  handle('seller:renameProject', (id: string, name: string) => renameSellerProject(id, name))
  handle('seller:deleteProject', (id: string) => {
    deleteSellerProject(id)
    return true
  })

  // ---- Konfigurasi (kv 'seller:config') ----
  handle('seller:getConfig', () => getConfig())
  handle('seller:saveConfig', (patch: Partial<SellerConfig>) => saveConfig(patch ?? {}))

  // ---- Impor ----
  handle('seller:inspectSheet', (filePath: string, sheetName?: string) => inspectSheet(filePath, sheetName))
  handle('seller:importCatalog', (req: ImportRequest) => importToProject(req))
  handle('seller:recheckPhotos', (project: SellerProject, photoDir?: string) => recheckProjectPhotos(requireProject(project), photoDir))
  handle('seller:createSample', async (dir?: string) => {
    let target = dir
    if (!target) {
      const w = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
      const opts = { title: 'Pilih folder untuk contoh katalog', properties: ['openDirectory' as const, 'createDirectory' as const] }
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled || !r.filePaths[0]) return null
      target = r.filePaths[0]
    }
    return createSampleCatalog(target)
  })

  // ---- Foto ----
  handle('seller:previewPhoto', (photo: string, options: PhotoOptions, discount: number | null) => previewPhoto(photo, options, discount ?? null))
  handle('seller:startPhotoBatch', (req: StartBatchRequest) => startPhotoBatch({ ...req, project: requireProject(req?.project) }))
  handle('seller:applyBatchResult', (project: SellerProject, jobId: string) => applyBatchResult(requireProject(project), jobId))

  // ---- Edit massal, campaign, riwayat harga ----
  handle('seller:bulkEdit', (project: SellerProject, op: BulkOp, ids?: string[] | null) => bulkEdit(requireProject(project), op, ids))
  handle('seller:applyCampaign', (project: SellerProject, req: CampaignRequest) => applyCampaignToProject(requireProject(project), req))
  handle('seller:priceHistory', (projectId: string) => listPriceHistory(projectId))
  handle('seller:clearPriceHistory', (projectId: string) => {
    clearPriceHistory(projectId)
    return true
  })

  // ---- Backup ----
  handle('seller:restoreBackup', (project: SellerProject, backupId: string) => restoreBackup(requireProject(project), backupId))
  handle('seller:restoreBackupFile', (project: SellerProject, filePath: string) => restoreBackupFile(requireProject(project), filePath))
  handle('seller:backupDir', (projectId: string) => {
    const dir = backupDir(projectId)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  })

  // ---- Ekspor ----
  handle('seller:exportCatalog', (project: SellerProject, template: string | ExportTemplate, filePath: string) => exportProjectCatalog(requireProject(project), template, filePath))
  handle('seller:exportPhotos', (project: SellerProject, destDir: string) => exportProjectPhotos(requireProject(project), destDir))
  handle('seller:exportChangeReport', (project: SellerProject, filePath: string) => exportProjectChanges(requireProject(project), filePath))
}
