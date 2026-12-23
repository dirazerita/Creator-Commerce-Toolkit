// Handler IPC Modul 1 — Batch Video Affiliate Studio. Satu-satunya file modul ini yang boleh mengimpor electron.
import fs from 'node:fs'
import { UserError } from '@shared/errors'
import { handle } from '../../core/ipc'
import { getSettings } from '../../core/settings'
import { guessColumn, readSheet } from '../../core/sheet'
import { extractPreviewFrame, findSrt, probeVideos, renderPreview } from './render'
import { loadVideoSettings, registerVideoRunner, saveVideoSettings, startVideoBatch } from './runner'
import { PRODUCT_COLUMN_CANDIDATES } from './logic'
import type { PreviewFrameRequest, ProductColumnMap, RenderPreviewRequest, StartBatchRequest, VideoSettings } from './types'

let previewCtrl: AbortController | null = null

export function registerVideoModule(): void {
  registerVideoRunner()

  handle('video:getSettings', () => loadVideoSettings())
  handle('video:saveSettings', (s: VideoSettings) => saveVideoSettings(s))
  handle('video:defaultOutputDir', () => getSettings().outputDir)

  handle('video:probe', (paths: string[], opts?: { deep?: boolean; srtFolder?: string }) => {
    if (!Array.isArray(paths)) throw new UserError('Daftar video tidak valid.')
    return probeVideos(paths.slice(0, 5000), opts ?? {})
  })

  handle('video:findSrt', (paths: string[], srtFolder?: string) => {
    const out: Record<string, string | null> = {}
    for (const p of paths ?? []) out[p] = findSrt(p, srtFolder || undefined) ?? null
    return out
  })

  handle('video:importProducts', (filePath: string) => {
    const sheet = readSheet(filePath)
    if (!sheet.rows.length) throw new UserError('File produk tidak berisi baris data.')
    const mapping = {} as ProductColumnMap
    for (const key of Object.keys(PRODUCT_COLUMN_CANDIDATES) as (keyof ProductColumnMap)[]) {
      mapping[key] = guessColumn(sheet.headers, PRODUCT_COLUMN_CANDIDATES[key])
    }
    return { headers: sheet.headers, rows: sheet.rows.slice(0, 5000), mapping, sheetName: sheet.sheetName }
  })

  handle('video:previewFrame', (req: PreviewFrameRequest) => {
    if (!req?.path || !fs.existsSync(req.path)) throw new UserError('Video untuk pratinjau tidak ditemukan.')
    return extractPreviewFrame(req)
  })

  handle('video:renderPreview', async (req: RenderPreviewRequest) => {
    if (!req?.path || !fs.existsSync(req.path)) throw new UserError('Video untuk pratinjau tidak ditemukan.')
    previewCtrl?.abort()
    const ctrl = new AbortController()
    previewCtrl = ctrl
    try {
      return await renderPreview(req, ctrl.signal)
    } finally {
      if (previewCtrl === ctrl) previewCtrl = null
    }
  })

  handle('video:cancelPreview', () => {
    previewCtrl?.abort()
    previewCtrl = null
    return true
  })

  handle('video:startBatch', (req: StartBatchRequest) => startVideoBatch(req))
}
