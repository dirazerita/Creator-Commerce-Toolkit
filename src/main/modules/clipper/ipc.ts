// IPC Modul 2 — AI Clipper & Subtitle Studio. Satu-satunya file modul ini yang mengimpor electron (lewat core/ipc & core/events).
import fs from 'node:fs'
import path from 'node:path'
import type { Job, WhisperModelSize } from '@shared/types'
import { WHISPER_MODELS } from '@shared/constants'
import { UserError } from '@shared/errors'
import { toSrt, toTxt, type Segment } from '@shared/subtitle'
import { handle } from '../../core/ipc'
import { broadcast } from '../../core/events'
import { createJob, registerRunner } from '../../core/jobs'
import { assertWithinLimit } from '../../core/license'
import { findWhisperBinary, runtime, setWhisperPath } from '../../core/runtime'
import { getSettings, updateSettings } from '../../core/settings'
import { detectSilence, probe } from '../../core/ffmpeg'
import { deleteModel, downloadModel, isModelReady, listModelStatus, modelFilePath, modelInfo } from './models'
import { clipsCountedForLimit, createClipperProject, getClipperProject, importSrtTranscript, listClipperProjects, putClipperProject, removeClipperProject, setTranscript, writeClipperProject } from './project'
import { planClip, renderPreviewFrame } from './render'
import { clipperRunner, onClipStatus, projectOutputDir, type ClipJobOptions, type ClipJobPayload } from './runner'
import { DEFAULT_CLIP_EXPORT, normalizeSegments, type Clip, type ClipExportOptions, type ClipperProgress, type ClipperStatus } from './shared'
import { defaultThreads, transcribeFile } from './whisper'

const controllers = new Map<string, AbortController>()
const downloads = new Map<string, Promise<string>>()

function emit(p: ClipperProgress): void {
  broadcast('clipper:progress', p)
}

function whisperBinary(): string {
  const p = findWhisperBinary(runtime().resourcesDir, getSettings().whisperBinaryPath)
  setWhisperPath(p)
  return p
}

function status(): ClipperStatus {
  const wp = whisperBinary()
  const ok = !!wp && fs.existsSync(wp)
  return {
    whisper: { ok, path: wp, message: ok ? undefined : 'Program whisper.cpp tidak ditemukan. Atur lokasinya di Pengaturan, atau impor file SRT sebagai transkrip.' },
    models: listModelStatus(runtime().modelsDir),
    selectedModel: getSettings().whisperModel,
    threads: defaultThreads()
  }
}

function validSize(size: string): WhisperModelSize {
  if (!WHISPER_MODELS.some((m) => m.size === size)) throw new UserError('Pilihan model tidak dikenal.')
  return size as WhisperModelSize
}

/** Unduh model (sekali jalan per ukuran; panggilan bersamaan berbagi unduhan yang sama). */
function ensureModel(size: WhisperModelSize, signal?: AbortSignal, onProgress?: (p: number) => void): Promise<string> {
  const info = modelInfo(size)
  const file = modelFilePath(runtime().modelsDir, size)
  if (isModelReady(file, info.approxMb)) return Promise.resolve(file)
  let pending = downloads.get(size)
  if (!pending) {
    const ctrl = new AbortController()
    controllers.set(`model:${size}`, ctrl)
    pending = downloadModel(runtime().modelsDir, size, {
      signal: ctrl.signal,
      onProgress: (received, total) => {
        const t = total || info.approxMb * 1_000_000
        emit({ type: 'model', size, progress: Math.min(1, received / t), receivedMb: Math.round(received / 1_000_000), totalMb: Math.round(t / 1_000_000) })
      }
    })
      .then((p) => {
        emit({ type: 'model', size, progress: 1, receivedMb: info.approxMb, totalMb: info.approxMb, done: true })
        return p
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        emit({ type: 'model', size, progress: 0, receivedMb: 0, totalMb: info.approxMb, done: true, error: msg })
        throw err
      })
      .finally(() => {
        downloads.delete(size)
        controllers.delete(`model:${size}`)
      })
    downloads.set(size, pending)
  }
  if (!signal && !onProgress) return pending
  // Ikut memantau progres & pembatalan pemanggil (mis. transkripsi).
  return new Promise<string>((resolve, reject) => {
    const onAbort = () => {
      controllers.get(`model:${size}`)?.abort()
      reject(new Error('Dibatalkan oleh pengguna'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const timer = onProgress
      ? setInterval(() => {
          try {
            const st = fs.statSync(`${file}.part`)
            onProgress(Math.min(0.999, st.size / (info.approxMb * 1_000_000)))
          } catch {
            /* belum ada */
          }
        }, 500)
      : null
    pending!
      .then(resolve, reject)
      .finally(() => {
        if (timer) clearInterval(timer)
        signal?.removeEventListener('abort', onAbort)
      })
  })
}

async function transcribe(projectId: string, opts: { model?: WhisperModelSize; language?: string; threads?: number } = {}) {
  const project = getClipperProject(projectId)
  if (!fs.existsSync(project.sourcePath)) throw new UserError('Video sumber tidak ditemukan. Mungkin sudah dipindah atau dihapus.')
  const wp = whisperBinary()
  if (!wp || !fs.existsSync(wp)) throw new UserError('Program whisper.cpp tidak ditemukan. Atur lokasinya di Pengaturan, atau impor file SRT sebagai transkrip.')
  const size = validSize(opts.model ?? getSettings().whisperModel)
  const language = (opts.language || 'id').trim()
  const key = `transcribe:${projectId}`
  if (controllers.has(key)) throw new UserError('Transkripsi proyek ini sedang berjalan.')
  const ctrl = new AbortController()
  controllers.set(key, ctrl)
  const base = { type: 'transcribe' as const, projectId }
  try {
    emit({ ...base, phase: 'model', progress: 0, message: 'Menyiapkan model subtitle…' })
    const modelPath = await ensureModel(size, ctrl.signal, (p) => emit({ ...base, phase: 'model', progress: p, message: `Mengunduh model ${modelInfo(size).label}… ${Math.round(p * 100)}%` }))
    let whisperStart = 0
    const res = await transcribeFile(project.sourcePath, {
      whisperPath: wp,
      modelPath,
      language,
      threads: opts.threads,
      signal: ctrl.signal,
      duration: project.probe.duration,
      onProgress: (phase, p) => {
        if (phase === 'audio') return emit({ ...base, phase: 'audio', progress: p * 0.08, message: 'Mengekstrak audio…' })
        if (!whisperStart) whisperStart = Date.now()
        const elapsed = (Date.now() - whisperStart) / 1000
        const eta = p > 0.02 ? Math.round((elapsed / p) * (1 - p)) : undefined
        emit({ ...base, phase: 'whisper', progress: 0.08 + p * 0.92, etaSeconds: eta, message: `Mentranskripsi… ${Math.round(p * 100)}%` })
      }
    })
    emit({ ...base, phase: 'simpan', progress: 1, message: 'Menyimpan transkrip…' })
    const saved = setTranscript(projectId, res.segments, { language: res.language, model: size, source: 'whisper', elapsed: res.elapsed })
    emit({ ...base, phase: 'simpan', progress: 1, message: `Selesai: ${res.segments.length} segmen.`, done: true })
    return saved
  } catch (err) {
    const msg = ctrl.signal.aborted ? 'Dibatalkan oleh pengguna.' : err instanceof Error ? err.message : String(err)
    emit({ ...base, phase: 'whisper', progress: 0, message: msg, done: true, error: msg })
    throw err
  } finally {
    controllers.delete(key)
  }
}

async function silences(projectId: string, opts: { noiseDb?: number; minDuration?: number } = {}) {
  const project = getClipperProject(projectId)
  if (!fs.existsSync(project.sourcePath)) throw new UserError('Video sumber tidak ditemukan.')
  const key = `silence:${projectId}`
  controllers.get(key)?.abort()
  const ctrl = new AbortController()
  controllers.set(key, ctrl)
  const noiseDb = Math.min(-10, Math.max(-80, Number(opts.noiseDb ?? -32)))
  const minDuration = Math.min(5, Math.max(0.2, Number(opts.minDuration ?? 0.5)))
  try {
    const ranges = await detectSilence(project.sourcePath, {
      noiseDb,
      minDuration,
      total: project.probe.duration,
      signal: ctrl.signal,
      onProgress: (p) => emit({ type: 'silence', projectId, progress: p })
    })
    const fresh = getClipperProject(projectId)
    fresh.silences = { ranges, noiseDb, minDuration, createdAt: Date.now() }
    emit({ type: 'silence', projectId, progress: 1, done: true })
    return writeClipperProject(fresh)
  } catch (err) {
    emit({ type: 'silence', projectId, progress: 0, done: true, error: err instanceof Error ? err.message : String(err) })
    throw err
  } finally {
    controllers.delete(key)
  }
}

function mergeExportOptions(o?: Partial<ClipExportOptions>): ClipExportOptions {
  return {
    ...DEFAULT_CLIP_EXPORT,
    ...(o ?? {}),
    subStyle: { ...DEFAULT_CLIP_EXPORT.subStyle, ...(o?.subStyle ?? {}) },
    titleStyle: { ...DEFAULT_CLIP_EXPORT.titleStyle, ...(o?.titleStyle ?? {}) }
  }
}

function exportClips(projectId: string, clipIds: string[], options?: Partial<ClipExportOptions>): Job {
  const project = getClipperProject(projectId)
  if (!fs.existsSync(project.sourcePath)) throw new UserError('Video sumber tidak ditemukan. Mungkin sudah dipindah atau dihapus.')
  const ids = [...new Set(clipIds ?? [])]
  const clips = project.clips.filter((c) => ids.includes(c.id))
  if (!clips.length) throw new UserError('Pilih minimal satu klip untuk diekspor.')
  const bad = clips.find((c) => !(c.end - c.start > 0.2))
  if (bad) throw new UserError(`Klip "${bad.title || 'tanpa judul'}" memiliki waktu akhir sebelum waktu mulai.`)
  // Batas paket gratis dihitung per video sumber: klip yang pernah diekspor + klip baru.
  assertWithinLimit('clipsPerVideo', clipsCountedForLimit(project, clips.map((c) => c.id)))
  const exportOpts = mergeExportOptions(options)
  if (exportOpts.logoPath && !fs.existsSync(exportOpts.logoPath)) throw new UserError('File logo tidak ditemukan. Pilih ulang logo atau kosongkan.')
  project.exportOptions = exportOpts
  writeClipperProject(project)
  const outputDir = projectOutputDir(getSettings().outputDir, project.name)
  const jobOptions: ClipJobOptions = { projectId, export: exportOpts }
  return createJob({
    module: 'clipper',
    name: `Klip: ${project.name} (${clips.length} klip)`,
    outputDir,
    options: jobOptions,
    items: clips.map((clip) => {
      const payload: ClipJobPayload = { projectId, clipId: clip.id, clip, index: project.clips.findIndex((c) => c.id === clip.id) }
      return { label: clip.title || `Klip ${payload.index + 1}`, payload }
    })
  })
}

function writeText(target: string, content: string): string {
  if (!target) throw new UserError('Lokasi file belum dipilih.')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, 'utf8')
  return target
}

export function registerClipperModule(): void {
  registerRunner('clipper', clipperRunner)
  onClipStatus((e) => emit({ type: 'clipStatus', ...e }))

  // ---- Status & model ----
  handle('clipper:status', () => status())
  handle('clipper:setModel', (size: string) => {
    updateSettings({ whisperModel: validSize(size) })
    return status()
  })
  handle('clipper:downloadModel', async (size: string) => {
    await ensureModel(validSize(size))
    return status()
  })
  handle('clipper:cancelDownload', (size: string) => {
    controllers.get(`model:${size}`)?.abort()
    return true
  })
  handle('clipper:deleteModel', (size: string) => {
    const s = validSize(size)
    if (downloads.has(s)) throw new UserError('Model sedang diunduh. Batalkan dulu unduhannya.')
    deleteModel(runtime().modelsDir, s)
    return status()
  })

  // ---- Proyek ----
  handle('clipper:listProjects', () => listClipperProjects())
  handle('clipper:createProject', (sourcePath: string) => createClipperProject(sourcePath))
  handle('clipper:loadProject', (id: string) => getClipperProject(id))
  handle('clipper:saveProject', (project: Parameters<typeof putClipperProject>[0]) => putClipperProject(project))
  handle('clipper:deleteProject', (id: string) => {
    controllers.get(`transcribe:${id}`)?.abort()
    removeClipperProject(id)
    return true
  })
  handle('clipper:relinkSource', async (id: string, newPath: string) => {
    const p = getClipperProject(id)
    const info = await probe(newPath)
    if (!info.ok) throw new UserError(info.error ?? 'Video tidak bisa dibaca.')
    if (p.probe.duration && Math.abs(info.duration - p.probe.duration) > 2) throw new UserError('Durasi video berbeda dengan video asli proyek. Pilih file yang sama.')
    p.sourcePath = newPath
    p.probe = info
    return writeClipperProject(p)
  })
  handle('clipper:outputDir', (id: string) => {
    const p = getClipperProject(id)
    return projectOutputDir(getSettings().outputDir, p.name)
  })

  // ---- Transkrip ----
  handle('clipper:transcribe', (projectId: string, opts?: { model?: WhisperModelSize; language?: string; threads?: number }) => transcribe(projectId, opts))
  handle('clipper:cancelTranscribe', (projectId: string) => {
    controllers.get(`transcribe:${projectId}`)?.abort()
    return true
  })
  handle('clipper:importSrt', (projectId: string, srtPath: string) => importSrtTranscript(projectId, srtPath))
  handle('clipper:saveTranscript', (projectId: string, segments: Segment[]) => {
    const p = getClipperProject(projectId)
    if (!p.transcript) throw new UserError('Proyek belum punya transkrip.')
    p.transcript.segments = normalizeSegments(segments)
    return writeClipperProject(p)
  })
  handle('clipper:exportTranscript', (projectId: string, format: 'txt' | 'srt', target: string, segments?: Segment[]) => {
    const p = getClipperProject(projectId)
    const segs = segments ?? p.transcript?.segments ?? []
    if (!segs.length) throw new UserError('Transkrip masih kosong.')
    return writeText(target, format === 'srt' ? toSrt(segs) : toTxt(segs))
  })

  // ---- Jeda ----
  handle('clipper:detectSilence', (projectId: string, opts?: { noiseDb?: number; minDuration?: number }) => silences(projectId, opts))

  // ---- Klip ----
  handle('clipper:exportClipSrt', (projectId: string, clip: Clip, target: string, options?: Partial<ClipExportOptions>) => {
    const p = getClipperProject(projectId)
    const plan = planClip(clip, p.transcript?.segments ?? [], p.silences?.ranges ?? [], mergeExportOptions(options))
    if (!plan.sentences.length) throw new UserError('Tidak ada teks transkrip di rentang klip ini.')
    return writeText(target, toSrt(plan.sentences))
  })
  handle('clipper:preview', async (projectId: string, clip: Clip, options: Partial<ClipExportOptions>, at = 1) => {
    const p = getClipperProject(projectId)
    if (!fs.existsSync(p.sourcePath)) throw new UserError('Video sumber tidak ditemukan.')
    const out = path.join(runtime().tempDir, `pratinjau-klip-${Date.now()}.jpg`)
    // Bersihkan pratinjau lama.
    try {
      for (const f of fs.readdirSync(runtime().tempDir)) if (f.startsWith('pratinjau-klip-')) fs.rmSync(path.join(runtime().tempDir, f), { force: true })
    } catch {
      /* abaikan */
    }
    return renderPreviewFrame({ source: p.sourcePath, probe: p.probe, clip, segments: p.transcript?.segments ?? [], silences: p.silences?.ranges, options: mergeExportOptions(options), at, outFile: out })
  })
  handle('clipper:exportClips', (projectId: string, clipIds: string[], options?: Partial<ClipExportOptions>) => exportClips(projectId, clipIds, options))
}
