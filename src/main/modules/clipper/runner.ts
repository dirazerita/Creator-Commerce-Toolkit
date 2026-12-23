// Runner antrean untuk ekspor klip (satu item = satu klip). Tidak mengimpor electron.
import path from 'node:path'
import type { Job } from '@shared/types'
import { sanitizeFileName, slugify } from '@shared/filename'
import { friendlyError, UserError } from '@shared/errors'
import type { ModuleRunner, RunContext } from '../../core/jobs'
import { exportClip } from './render'
import { getClipperProject, markClipExported, patchClip } from './project'
import { DEFAULT_CLIP_EXPORT, type Clip, type ClipExportOptions, type ClipStatus } from './shared'

export interface ClipJobPayload {
  projectId: string
  clipId: string
  /** Salinan klip saat pekerjaan dibuat (dipakai bila klip sudah dihapus dari proyek). */
  clip: Clip
  index: number
}

export interface ClipJobOptions {
  projectId: string
  export: ClipExportOptions
}

type StatusListener = (e: { projectId: string; clipId: string; status: ClipStatus; outputs?: string[]; error?: string }) => void
let statusListener: StatusListener = () => undefined

export function onClipStatus(fn: StatusListener): void {
  statusListener = fn
}

function setStatus(projectId: string, clipId: string, status: ClipStatus, extra: Partial<Clip> = {}): void {
  patchClip(projectId, clipId, { status, ...extra })
  statusListener({ projectId, clipId, status, outputs: extra.outputs, error: extra.error })
}

export function clipBaseName(index: number, title: string, clipId: string): string {
  const slug = title.trim() ? slugify(title, 50) : `klip-${clipId.slice(-5)}`
  return sanitizeFileName(`${String(index + 1).padStart(2, '0')}-${slug}`)
}

/** Folder hasil: <outputDir>/AI Clipper/<nama proyek>. */
export function projectOutputDir(baseOutputDir: string, projectName: string): string {
  return path.join(baseOutputDir, 'AI Clipper', sanitizeFileName(projectName || 'Proyek', 80))
}

export async function runClipItem(ctx: RunContext): Promise<string[]> {
  const payload = ctx.item.payload as ClipJobPayload
  const opts = ctx.job.options as ClipJobOptions
  const project = getClipperProject(payload.projectId)
  const clip = project.clips.find((c) => c.id === payload.clipId) ?? payload.clip
  if (!clip) throw new UserError('Klip tidak ditemukan di proyek.')
  setStatus(project.id, clip.id, 'proses')
  try {
    const outputs = await exportClip({
      source: project.sourcePath,
      probe: project.probe,
      clip,
      segments: project.transcript?.segments ?? [],
      silences: project.silences?.ranges,
      options: { ...DEFAULT_CLIP_EXPORT, ...opts.export },
      outDir: ctx.job.outputDir,
      baseName: clipBaseName(payload.index, clip.title, clip.id),
      signal: ctx.signal,
      onProgress: ctx.progress,
      onLog: ctx.log
    })
    markClipExported(project.id, clip.id)
    setStatus(project.id, clip.id, 'diekspor', { outputs, error: undefined, exportedAt: Date.now() })
    return outputs
  } catch (err) {
    if (ctx.signal.aborted) setStatus(project.id, clip.id, clip.outputs?.length ? 'diekspor' : 'draft', { exportedAt: Date.now() })
    else setStatus(project.id, clip.id, 'gagal', { error: friendlyError(err), exportedAt: Date.now() })
    throw err
  }
}

export const clipperRunner: ModuleRunner = {
  runItem: runClipItem,
  concurrency: (_job: Job) => 1
}
