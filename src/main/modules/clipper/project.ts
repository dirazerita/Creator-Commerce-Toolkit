// Penyimpanan proyek AI Clipper di SQLite (tabel projects, module 'clipper'). Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { UserError } from '@shared/errors'
import { parseSrt, type Segment } from '@shared/subtitle'
import { deleteProject, listProjects, loadProject, saveProject } from '../../core/db'
import { probe } from '../../core/ffmpeg'
import { DEFAULT_CLIP_EXPORT, normalizeSegments, type Clip, type ClipperProject, type ClipperProjectSummary } from './shared'

export const MODULE = 'clipper'

export async function createClipperProject(sourcePath: string): Promise<ClipperProject> {
  if (!sourcePath || !fs.existsSync(sourcePath)) throw new UserError('File video tidak ditemukan.')
  const info = await probe(sourcePath)
  if (!info.ok) throw new UserError(info.error ?? 'Video tidak bisa dibaca.')
  if (!info.hasAudio) throw new UserError('Video ini tidak memiliki audio, sehingga tidak bisa ditranskripsi. Pilih video lain.')
  const now = Date.now()
  const project: ClipperProject = {
    version: 1,
    id: randomUUID(),
    name: path.basename(sourcePath).replace(/\.[^.]+$/, ''),
    sourcePath,
    probe: info,
    createdAt: now,
    updatedAt: now,
    clips: [],
    exportOptions: { ...DEFAULT_CLIP_EXPORT }
  }
  saveProject({ id: project.id, module: MODULE, name: project.name, data: project })
  return project
}

export function getClipperProject(id: string): ClipperProject {
  const row = loadProject<ClipperProject>(id)
  if (!row || row.module !== MODULE) throw new UserError('Proyek tidak ditemukan. Mungkin sudah dihapus.')
  const p = row.data
  p.clips = p.clips ?? []
  p.exportOptions = { ...DEFAULT_CLIP_EXPORT, ...(p.exportOptions ?? {}), subStyle: { ...DEFAULT_CLIP_EXPORT.subStyle, ...(p.exportOptions?.subStyle ?? {}) }, titleStyle: { ...DEFAULT_CLIP_EXPORT.titleStyle, ...(p.exportOptions?.titleStyle ?? {}) } }
  p.name = row.name || p.name
  return p
}

/**
 * Simpan proyek dari renderer. Status ekspor klip yang lebih baru di database (hasil pekerjaan latar)
 * tidak ditimpa oleh salinan renderer yang lebih lama.
 */
export function putClipperProject(input: ClipperProject): ClipperProject {
  if (!input?.id) throw new UserError('Data proyek tidak valid.')
  let stored: ClipperProject | null = null
  try {
    stored = getClipperProject(input.id)
  } catch {
    stored = null
  }
  const clips: Clip[] = (input.clips ?? []).map((c) => {
    const s = stored?.clips.find((x) => x.id === c.id)
    if (s && (s.exportedAt ?? 0) > (c.exportedAt ?? 0)) return { ...c, status: s.status, outputs: s.outputs, error: s.error, exportedAt: s.exportedAt }
    if (s && s.status === 'proses' && c.status !== 'proses') return { ...c, status: s.status }
    return c
  })
  const project: ClipperProject = {
    ...input,
    name: (input.name ?? '').trim() || stored?.name || 'Proyek tanpa nama',
    // Transkrip & jeda tidak boleh hilang karena salinan renderer belum memuatnya.
    transcript: (stored?.transcript?.createdAt ?? 0) > (input.transcript?.createdAt ?? 0) ? stored?.transcript : input.transcript ?? stored?.transcript,
    silences: (stored?.silences?.createdAt ?? 0) > (input.silences?.createdAt ?? 0) ? stored?.silences : input.silences ?? stored?.silences,
    clips,
    exportedClipIds: stored?.exportedClipIds ?? [],
    updatedAt: Date.now()
  }
  saveProject({ id: project.id, module: MODULE, name: project.name, data: project })
  return project
}

export function writeClipperProject(project: ClipperProject): ClipperProject {
  project.updatedAt = Date.now()
  saveProject({ id: project.id, module: MODULE, name: project.name, data: project })
  return project
}

/** Catat klip yang berhasil diekspor (dipakai untuk batas paket gratis per video). */
export function markClipExported(projectId: string, clipId: string): void {
  try {
    const p = getClipperProject(projectId)
    p.exportedClipIds = [...new Set([...(p.exportedClipIds ?? []), clipId])]
    writeClipperProject(p)
  } catch {
    /* proyek sudah dihapus */
  }
}

/** Jumlah klip yang dihitung untuk batas per video: yang pernah diekspor + yang akan diekspor. */
export function clipsCountedForLimit(project: ClipperProject, requestedIds: string[]): number {
  return new Set([...(project.exportedClipIds ?? []), ...requestedIds]).size
}

export function patchClip(projectId: string, clipId: string, patch: Partial<Clip>): ClipperProject | null {
  let p: ClipperProject
  try {
    p = getClipperProject(projectId)
  } catch {
    return null
  }
  const c = p.clips.find((x) => x.id === clipId)
  if (!c) return null
  Object.assign(c, patch)
  return writeClipperProject(p)
}

export function listClipperProjects(): ClipperProjectSummary[] {
  return listProjects(MODULE).map((r) => {
    let p: ClipperProject | null = null
    try {
      p = getClipperProject(r.id)
    } catch {
      p = null
    }
    return {
      id: r.id,
      name: r.name,
      sourcePath: p?.sourcePath ?? '',
      duration: p?.probe?.duration ?? 0,
      hasTranscript: !!p?.transcript?.segments?.length,
      segmentCount: p?.transcript?.segments?.length ?? 0,
      clipCount: p?.clips?.length ?? 0,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      sourceExists: !!p?.sourcePath && fs.existsSync(p.sourcePath)
    }
  })
}

export function removeClipperProject(id: string): void {
  deleteProject(id)
}

export function setTranscript(projectId: string, segments: Segment[], meta: { language: string; model: string; source: 'whisper' | 'srt'; elapsed?: number }): ClipperProject {
  const p = getClipperProject(projectId)
  p.transcript = { segments: normalizeSegments(segments), language: meta.language, model: meta.model, source: meta.source, createdAt: Date.now(), elapsed: meta.elapsed }
  return writeClipperProject(p)
}

export function importSrtTranscript(projectId: string, srtPath: string): ClipperProject {
  if (!srtPath || !fs.existsSync(srtPath)) throw new UserError('File SRT tidak ditemukan.')
  const st = fs.statSync(srtPath)
  if (st.size > 20_000_000) throw new UserError('File SRT terlalu besar.')
  const segs = parseSrt(fs.readFileSync(srtPath, 'utf8'))
  if (!segs.length) throw new UserError('File SRT tidak berisi subtitle yang bisa dibaca.')
  return setTranscript(projectId, segs, { language: 'id', model: 'srt', source: 'srt' })
}
