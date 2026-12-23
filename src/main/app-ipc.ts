// Handler IPC bersama: status aplikasi, dialog, folder, antrean, template, lisensi, pengaturan, update.
import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, clipboard, dialog, shell } from 'electron'
import type { AppStatus, ModuleId, Settings, TemplateType, UpdateInfo } from '@shared/types'
import { UPDATE_REPO_API, WHISPER_MODELS } from '@shared/constants'
import { UserError } from '@shared/errors'
import { handle } from './core/ipc'
import { runtime, setWhisperPath, findWhisperBinary } from './core/runtime'
import { ffmpegVersion, runProcess } from './core/ffmpeg'
import * as jobs from './core/jobs'
import * as templates from './core/templates'
import * as license from './core/license'
import { getSettings, updateSettings } from './core/settings'
import { kvGet, kvSet } from './core/db'

function win(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
}

let ffmpegCache: { ok: boolean; version?: string; error?: string } | null = null

async function checkFfmpeg(): Promise<{ ok: boolean; version?: string; error?: string }> {
  if (ffmpegCache?.ok) return ffmpegCache
  try {
    ffmpegCache = { ok: true, version: await ffmpegVersion() }
  } catch (err) {
    ffmpegCache = { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  return ffmpegCache
}

async function checkFfprobe(): Promise<{ ok: boolean; error?: string }> {
  try {
    await runProcess(runtime().ffprobePath, ['-version'])
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function modelPath(size: Settings['whisperModel']): string {
  const info = WHISPER_MODELS.find((m) => m.size === size) ?? WHISPER_MODELS[1]
  return path.join(runtime().modelsDir, info.file)
}

export async function getAppStatus(): Promise<AppStatus> {
  const s = getSettings()
  const ff = await checkFfmpeg()
  const fp = await checkFfprobe()
  const whisperPath = findWhisperBinary(runtime().resourcesDir, s.whisperBinaryPath)
  setWhisperPath(whisperPath)
  const mp = modelPath(s.whisperModel)
  let sizeMb = 0
  try {
    sizeMb = Math.round(fs.statSync(mp).size / 1_000_000)
  } catch {
    /* belum ada */
  }
  return {
    version: app.getVersion(),
    ffmpeg: { ok: ff.ok, path: runtime().ffmpegPath, version: ff.version, error: ff.error },
    ffprobe: { ok: fp.ok, path: runtime().ffprobePath, error: fp.error },
    whisper: { ok: !!whisperPath && fs.existsSync(whisperPath), path: whisperPath, error: whisperPath ? undefined : 'Binary whisper.cpp tidak ditemukan.' },
    whisperModel: { size: s.whisperModel, ok: sizeMb > 10, path: mp, sizeMb },
    license: license.getLicenseState(),
    limits: license.currentLimits(),
    stats: jobs.jobStats(),
    recentJobs: jobs.listHistory(8),
    isPackaged: app.isPackaged
  }
}

function compareVersion(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => Number(x) || 0)
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => Number(x) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export async function checkUpdate(): Promise<UpdateInfo> {
  const current = app.getVersion()
  const s = getSettings()
  const url = s.updateManifestUrl || UPDATE_REPO_API
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 15000)
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'CreatorCommerceToolkit' }, signal: ctrl.signal })
    clearTimeout(t)
    if (res.status === 404) return { current, hasUpdate: false, message: 'Belum ada rilis yang diterbitkan.' }
    if (!res.ok) return { current, hasUpdate: false, message: `Server update menjawab HTTP ${res.status}.` }
    const data = (await res.json()) as { tag_name?: string; version?: string; body?: string; notes?: string; html_url?: string; url?: string }
    const latest = (data.version ?? data.tag_name ?? '').replace(/^v/, '')
    if (!latest) return { current, hasUpdate: false, message: 'Informasi versi tidak ditemukan.' }
    const hasUpdate = compareVersion(latest, current) > 0
    const lic = license.getLicenseState()
    let message = hasUpdate ? `Versi ${latest} tersedia.` : 'Anda sudah memakai versi terbaru.'
    if (hasUpdate && lic.active && lic.updatesExpired) message += ' Masa update lisensi Anda sudah habis; perpanjang untuk memakai versi baru.'
    return { current, latest, hasUpdate, notes: data.body ?? data.notes, url: data.html_url ?? data.url, message }
  } catch {
    return { current, hasUpdate: false, message: 'Tidak bisa memeriksa update. Periksa koneksi internet.' }
  }
}

function listFiles(dir: string, exts: string[], recursive: boolean, out: string[] = [], depth = 0): string[] {
  if (depth > 8 || out.length > 20000) return out
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (recursive) listFiles(full, exts, recursive, out, depth + 1)
    } else if (exts.includes(path.extname(e.name).toLowerCase())) out.push(full)
  }
  return out
}

export function registerAppIpc(): void {
  handle('app:status', () => getAppStatus())
  handle('app:openPath', async (p: string) => {
    if (!p || !fs.existsSync(p)) throw new UserError('Folder/file tidak ditemukan. Mungkin sudah dipindah atau dihapus.')
    const err = await shell.openPath(p)
    if (err) throw new UserError(`Tidak bisa membuka: ${err}`)
    return true
  })
  handle('app:showItem', (p: string) => {
    if (!p || !fs.existsSync(p)) throw new UserError('File tidak ditemukan.')
    shell.showItemInFolder(p)
    return true
  })
  handle('app:openExternal', async (url: string) => {
    if (!/^https:\/\//i.test(url)) throw new UserError('Alamat tidak diizinkan.')
    await shell.openExternal(url)
    return true
  })
  handle('app:copyText', (text: string) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })
  handle('app:checkUpdate', () => checkUpdate())
  handle('app:listFiles', (paths: string[], exts: string[], recursive = true) => {
    const out: string[] = []
    for (const p of paths) {
      try {
        const st = fs.statSync(p)
        if (st.isDirectory()) listFiles(p, exts, recursive, out)
        else if (exts.includes(path.extname(p).toLowerCase())) out.push(p)
      } catch {
        /* lewati */
      }
    }
    return [...new Set(out)]
  })
  handle('app:fileExists', (p: string) => !!p && fs.existsSync(p))
  handle('app:readTextFile', (p: string) => {
    const st = fs.statSync(p)
    if (st.size > 20_000_000) throw new UserError('File terlalu besar.')
    return fs.readFileSync(p, 'utf8')
  })
  handle('app:writeTextFile', (p: string, content: string) => {
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, content, 'utf8')
    return p
  })

  // ---- Dialog ----
  handle('dialog:openFiles', async (opts: { title?: string; filters?: { name: string; extensions: string[] }[]; multi?: boolean; directory?: boolean; defaultPath?: string }) => {
    const w = win()
    const props: ('openFile' | 'openDirectory' | 'multiSelections')[] = [opts?.directory ? 'openDirectory' : 'openFile']
    if (opts?.multi) props.push('multiSelections')
    const options = { title: opts?.title, filters: opts?.filters, properties: props, defaultPath: opts?.defaultPath }
    const r = w ? await dialog.showOpenDialog(w, options) : await dialog.showOpenDialog(options)
    return r.canceled ? [] : r.filePaths
  })
  handle('dialog:saveFile', async (opts: { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => {
    const w = win()
    const r = w ? await dialog.showSaveDialog(w, opts ?? {}) : await dialog.showSaveDialog(opts ?? {})
    return r.canceled ? null : (r.filePath ?? null)
  })

  // ---- Antrean & riwayat ----
  handle('jobs:active', () => jobs.listActiveJobs())
  handle('jobs:history', (limit?: number, module?: ModuleId) => jobs.listHistory(limit ?? 100, module))
  handle('jobs:get', (id: string) => jobs.getJob(id) ?? null)
  handle('jobs:cancel', (id: string) => jobs.cancelJob(id))
  handle('jobs:cancelItem', (jobId: string, itemId: string) => jobs.cancelItem(jobId, itemId))
  handle('jobs:retryFailed', (id: string) => jobs.retryFailed(id))
  handle('jobs:log', (id: string) => jobs.jobLogText(id))
  handle('jobs:deleteHistory', (id: string) => jobs.deleteHistory(id))
  handle('jobs:clearHistory', () => jobs.clearHistory())

  // ---- Template ----
  handle('templates:list', (type?: TemplateType) => templates.listTemplates(type))
  handle('templates:save', (t: { id?: string; type: TemplateType; name: string; content: string }) => templates.saveTemplate(t))
  handle('templates:duplicate', (id: string) => templates.duplicateTemplate(id))
  handle('templates:delete', (id: string) => templates.deleteTemplate(id))
  handle('templates:export', async (onlyUser = true) => {
    const target = await dialog.showSaveDialog({ title: 'Ekspor template', defaultPath: 'template-cct.json', filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (target.canceled || !target.filePath) return null
    fs.writeFileSync(target.filePath, JSON.stringify(templates.exportTemplates(onlyUser), null, 2), 'utf8')
    return target.filePath
  })
  handle('templates:import', async () => {
    const r = await dialog.showOpenDialog({ title: 'Impor template', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] })
    if (r.canceled || !r.filePaths[0]) return null
    let data: unknown
    try {
      data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
    } catch {
      throw new UserError('File bukan JSON yang valid.')
    }
    return templates.importTemplates(data)
  })

  // ---- Lisensi ----
  handle('license:state', () => license.getLicenseState())
  handle('license:activate', (code: string, transfer = false) => license.activateOnline(getSettings().licenseServerUrl, code, app.getVersion(), transfer))
  handle('license:installToken', (token: string) => license.installToken(token))
  handle('license:deactivate', () => license.deactivate(getSettings().licenseServerUrl))
  handle('license:removeLocal', () => license.removeLocalLicense())

  // ---- Pengaturan ----
  handle('settings:get', () => getSettings())
  handle('settings:update', (patch: Partial<Settings>) => {
    const next = updateSettings(patch)
    if ('whisperBinaryPath' in patch) setWhisperPath(findWhisperBinary(runtime().resourcesDir, next.whisperBinaryPath))
    return next
  })
  handle('settings:backup', async () => {
    const r = await dialog.showSaveDialog({ title: 'Backup pengaturan & template', defaultPath: `backup-cct-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return null
    const data = { format: 'creator-commerce-toolkit/backup', version: 1, createdAt: new Date().toISOString(), settings: getSettings(), templates: templates.exportTemplates(true), extra: { videoPresets: kvGet('video:presets', null), sellerConfig: kvGet('seller:config', null) } }
    fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2), 'utf8')
    return r.filePath
  })
  handle('settings:restore', async () => {
    const r = await dialog.showOpenDialog({ title: 'Pulihkan backup', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] })
    if (r.canceled || !r.filePaths[0]) return null
    let data: { format?: string; settings?: Partial<Settings>; templates?: unknown; extra?: { videoPresets?: unknown; sellerConfig?: unknown } }
    try {
      data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
    } catch {
      throw new UserError('File backup bukan JSON yang valid.')
    }
    if (data.format !== 'creator-commerce-toolkit/backup') throw new UserError('File ini bukan backup Creator Commerce Toolkit.')
    const settings = data.settings ? updateSettings(data.settings) : getSettings()
    const imported = data.templates ? templates.importTemplates(data.templates) : 0
    if (data.extra?.videoPresets) kvSet('video:presets', data.extra.videoPresets)
    if (data.extra?.sellerConfig) kvSet('seller:config', data.extra.sellerConfig)
    return { settings, templatesImported: imported }
  })
}
