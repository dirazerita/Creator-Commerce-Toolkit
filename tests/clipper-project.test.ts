import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { initRuntime } from '../src/main/core/runtime'
import { openDb } from '../src/main/core/db'
import { createJob, registerRunner, waitForJob } from '../src/main/core/jobs'
import { probe } from '../src/main/core/ffmpeg'
import { createClipperProject, getClipperProject, importSrtTranscript, listClipperProjects, putClipperProject, removeClipperProject } from '../src/main/modules/clipper/project'
import { clipperRunner, clipBaseName, onClipStatus, projectOutputDir, type ClipJobOptions } from '../src/main/modules/clipper/runner'
import { fakeSegments, makeTestVideo } from '../src/main/modules/clipper/smoke'
import { DEFAULT_CLIP_EXPORT, newId, type Clip } from '../src/main/modules/clipper/shared'

let tmp = ''
let src = ''

beforeAll(async () => {
  process.env.CCT_FFMPEG_PATH = '/usr/local/bin/ffmpeg'
  process.env.CCT_FFPROBE_PATH = '/usr/local/bin/ffprobe'
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-clipper-p-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: tmp, isPackaged: false, appVersion: '0.0.0' })
  await openDb(path.join(tmp, 'data.sqlite'))
  src = path.join(tmp, 'Podcast Episode 1.mp4')
  await makeTestVideo(src, 10)
})

describe('proyek & antrean ekspor klip', () => {
  it('buat, simpan, impor SRT, daftar, dan hapus proyek', async () => {
    const p = await createClipperProject(src)
    expect(p.name).toBe('Podcast Episode 1')
    expect(p.probe.duration).toBeGreaterThan(9)
    const srt = path.join(tmp, 'tes.srt')
    fs.writeFileSync(srt, '1\n00:00:00,200 --> 00:00:02,900\nHalo semuanya.\n\n2\n00:00:04,600 --> 00:00:06,900\nTips jualan online.\n')
    const withT = importSrtTranscript(p.id, srt)
    expect(withT.transcript?.segments).toHaveLength(2)
    expect(withT.transcript?.segments[0].words?.length).toBe(2)
    // Salinan renderer tanpa transkrip tidak menghapus transkrip tersimpan.
    const saved = putClipperProject({ ...p, name: 'Ganti nama', transcript: undefined })
    expect(saved.transcript?.segments).toHaveLength(2)
    const list = listClipperProjects()
    expect(list.find((x) => x.id === p.id)).toMatchObject({ name: 'Ganti nama', hasTranscript: true, sourceExists: true })
    removeClipperProject(p.id)
    expect(() => getClipperProject(p.id)).toThrow(/tidak ditemukan/)
    await expect(createClipperProject(path.join(tmp, 'tidak-ada.mp4'))).rejects.toThrow(/tidak ditemukan/)
  })

  it('ekspor 2 klip lewat core/jobs, status klip tersimpan', async () => {
    registerRunner('clipper', clipperRunner)
    const events: string[] = []
    onClipStatus((e) => events.push(`${e.clipId}:${e.status}`))
    const p = await createClipperProject(src)
    const mk = (title: string, start: number, end: number): Clip => ({ id: newId(), title, start, end, removeSilence: true, status: 'draft', createdAt: Date.now() })
    p.clips = [mk('Klip satu', 0, 6), mk('Klip dua', 4, 9)]
    p.transcript = { segments: fakeSegments(), language: 'id', model: 'tes', source: 'srt', createdAt: Date.now() }
    putClipperProject(p)
    const outputDir = projectOutputDir(path.join(tmp, 'out'), p.name)
    const options: ClipJobOptions = { projectId: p.id, export: { ...DEFAULT_CLIP_EXPORT, quality: 'kecil', layout: 'tengah' } }
    const job = createJob({ module: 'clipper', name: 'tes', outputDir, options, items: p.clips.map((clip, index) => ({ label: clip.title, payload: { projectId: p.id, clipId: clip.id, clip, index } })) })
    const done = await waitForJob(job.id, 120_000)
    expect(done.items.map((i) => i.status)).toEqual(['berhasil', 'berhasil'])
    expect(done.units).toBe(2)
    const first = done.items[0].outputs
    expect(path.basename(first[0])).toBe(`${clipBaseName(0, 'Klip satu', p.clips[0].id)}.mp4`)
    expect(first.some((f) => f.endsWith('.jpg'))).toBe(true)
    const info = await probe(first[0])
    expect([info.width, info.height]).toEqual([1080, 1920])
    // Jeda 3–4,5 dibuang dari klip 0–6 dengan deteksi jeda per klip.
    expect(info.duration).toBeLessThan(5.2)
    const after = getClipperProject(p.id)
    expect(after.clips.map((c) => c.status)).toEqual(['diekspor', 'diekspor'])
    expect(events.filter((e) => e.endsWith(':proses'))).toHaveLength(2)
    expect(outputDir).toContain(path.join('AI Clipper', 'Podcast Episode 1'))
  })
})

describe('batas klip per video', () => {
  it('menghitung klip yang pernah diekspor + yang diminta', async () => {
    const { clipsCountedForLimit, markClipExported } = await import('../src/main/modules/clipper/project')
    const p = await createClipperProject(src)
    markClipExported(p.id, 'a')
    markClipExported(p.id, 'b')
    const fresh = getClipperProject(p.id)
    expect(clipsCountedForLimit(fresh, ['b', 'c'])).toBe(3)
    // Salinan renderer tidak bisa mengosongkan daftar ini.
    const saved = putClipperProject({ ...fresh, exportedClipIds: [] })
    expect(saved.exportedClipIds).toEqual(['a', 'b'])
  })
})
