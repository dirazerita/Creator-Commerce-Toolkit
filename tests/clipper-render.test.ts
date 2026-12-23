import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { initRuntime } from '../src/main/core/runtime'
import { detectSilence, extractFrame, probe } from '../src/main/core/ffmpeg'
import { exportClip, planClip, buildFilterGraph, renderPreviewFrame } from '../src/main/modules/clipper/render'
import { fakeSegments, makeTestVideo, smokeClipper } from '../src/main/modules/clipper/smoke'
import { DEFAULT_CLIP_EXPORT, clipWords, clipWarnings, computeKeepRanges, keepDuration, parseTimeInput, snapToPause, titleFromTemplate, autoTitle, clipSentenceSegments } from '../src/main/modules/clipper/shared'

let tmp = ''
let src = ''

beforeAll(async () => {
  process.env.CCT_FFMPEG_PATH = '/usr/local/bin/ffmpeg'
  process.env.CCT_FFPROBE_PATH = '/usr/local/bin/ffprobe'
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-clipper-r-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: tmp, isPackaged: false, appVersion: '0.0.0' })
  src = path.join(tmp, 'sumber uji.mp4')
  await makeTestVideo(src)
})

describe('logika klip murni', () => {
  it('rentang dipertahankan saat jeda dibuang', () => {
    const keep = computeKeepRanges({ start: 0, end: 12 }, [{ start: 3, end: 4.5 }, { start: 7, end: 8.2 }, { start: 10, end: 10.3 }], { minGap: 0.6, pad: 0.1 })
    expect(keep).toEqual([
      { start: 0, end: 3.1 },
      { start: 4.4, end: 7.1 },
      { start: 8.1, end: 12 }
    ])
    expect(keepDuration(keep)).toBeCloseTo(9.7)
    // Jeda di luar klip & klip tanpa jeda.
    expect(computeKeepRanges({ start: 5, end: 6 }, [{ start: 3, end: 4.5 }])).toEqual([{ start: 5, end: 6 }])
    // Jeda di awal klip memotong awal.
    expect(computeKeepRanges({ start: 3.2, end: 6 }, [{ start: 3, end: 4.5 }], { pad: 0.1 })).toEqual([{ start: 4.4, end: 6 }])
  })

  it('pemetaan waktu kata setelah jeda dibuang', () => {
    const segs = [{ id: 'a', start: 4.6, end: 5.6, text: 'satu dua', words: [{ text: 'satu', start: 4.6, end: 5.0 }, { text: 'dua', start: 5.1, end: 5.6 }] }]
    const keep = [{ start: 0, end: 3.1 }, { start: 4.4, end: 7.1 }]
    const words = clipWords(segs, { start: 0, end: 7.1 }, keep)
    expect(words[0].start).toBeCloseTo(3.1 + 0.2)
    expect(words[1].end).toBeCloseTo(3.1 + 1.2)
    const sentences = clipSentenceSegments(segs, { start: 0, end: 7.1 }, keep)
    expect(sentences[0].start).toBeCloseTo(3.3)
    // Tanpa buang jeda: relatif terhadap awal klip.
    const w2 = clipWords(segs, { start: 4, end: 6 })
    expect(w2[0].start).toBeCloseTo(0.6)
  })

  it('saran potong di jeda terdekat & peringatan durasi', () => {
    const sil = [{ start: 3, end: 4.5 }, { start: 7, end: 8.2 }]
    expect(snapToPause(4.9, sil)).toBeCloseTo(3.75)
    expect(snapToPause(7.5, sil)).toBeCloseTo(7.6)
    expect(snapToPause(20, sil)).toBeNull()
    expect(clipWarnings({ start: 0, end: 5 })[0].message).toMatch(/pendek/)
    expect(clipWarnings({ start: 0, end: 200 })[0].message).toMatch(/panjang/)
    expect(clipWarnings({ start: 0, end: 75 })[0].tone).toBe('info')
    expect(clipWarnings({ start: 0, end: 30 })).toHaveLength(0)
    expect(clipWarnings({ start: 5, end: 4 })[0].tone).toBe('error')
  })

  it('judul dari template & waktu input', () => {
    const tpl = '{judul_klip}\nBagian ini penting banget\nJarang yang tahu: {judul_klip}'
    expect(titleFromTemplate(tpl, 0, { judul_klip: 'Tips jualan' })).toBe('Tips jualan')
    expect(titleFromTemplate(tpl, 2, { judul_klip: 'Tips jualan' })).toBe('Jarang yang tahu: Tips jualan')
    expect(titleFromTemplate(tpl, 4, { judul_klip: 'X' })).toBe('Bagian ini penting banget')
    expect(autoTitle(fakeSegments(), { start: 4, end: 7 })).toBe('Hari ini kita bahas tips jualan online')
    expect(parseTimeInput('1:05')).toBe(65)
    expect(parseTimeInput('1:02:03,5')).toBeCloseTo(3723.5)
    expect(parseTimeInput('12.5')).toBe(12.5)
    expect(parseTimeInput('abc')).toBeNull()
  })

  it('filter graph memakai path ASS relatif dan concat untuk beberapa potongan', () => {
    const g = buildFilterGraph({ keepRel: [{ start: 0, end: 1 }, { start: 2, end: 3 }], hasAudio: true, layout: 'blur', hasLogo: true, logoSizePct: 15, logoPosition: 'kanan-atas', assFile: 'clip.ass', fontsDir: 'fonts' })
    expect(g.graph).toContain('concat=n=2:v=1:a=1')
    expect(g.graph).toContain('subtitles=clip.ass:fontsdir=fonts')
    expect(g.graph).toContain('boxblur')
    expect(g.aOut).toBe('[ac]')
    const plan = planClip({ start: 0, end: 12, title: 'Judul', removeSilence: true }, fakeSegments(), [{ start: 3, end: 4.5 }], DEFAULT_CLIP_EXPORT)
    expect(plan.keep.length).toBe(2)
    expect(plan.ass).toContain('Style: Subtitle,Inter')
    expect(plan.ass).toContain('\\1c&H') // sorotan kata aktif
  })
})

describe('FFmpeg nyata', () => {
  it('mendeteksi dua jeda di video uji', async () => {
    const sil = await detectSilence(src, { noiseDb: -40, minDuration: 0.5, total: 12 })
    expect(sil.length).toBe(2)
    expect(sil[0].start).toBeGreaterThan(2.8)
    expect(sil[0].end).toBeLessThan(4.7)
    expect(sil[1].start).toBeGreaterThan(6.8)
  })

  it('ekspor klip lengkap (crop tengah, kalimat, logo, tanpa buang jeda)', async () => {
    const logo = path.join(tmp, 'logo.png')
    const { execFileSync } = await import('node:child_process')
    execFileSync('/usr/local/bin/ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red@0.8:s=200x100,format=rgba', '-frames:v', '1', logo])
    const outDir = path.join(tmp, 'hasil kalimat')
    const progress: number[] = []
    const outputs = await exportClip({
      source: src,
      probe: await probe(src),
      clip: { start: 2, end: 10, title: 'Bagian penting', removeSilence: false },
      segments: fakeSegments(),
      options: { ...DEFAULT_CLIP_EXPORT, layout: 'tengah', subtitleMode: 'kalimat', logoPath: logo, quality: 'kecil', captionTemplate: '{judul_klip} — oleh {akun|kami}', hashtagTemplate: 'podcast, #tips tips' },
      outDir,
      baseName: '02-bagian-penting',
      onProgress: (p) => progress.push(p)
    })
    const mp4 = outputs[0]
    const info = await probe(mp4)
    expect(info.width).toBe(1080)
    expect(info.height).toBe(1920)
    expect(info.duration).toBeGreaterThan(7.7)
    expect(info.duration).toBeLessThan(8.4)
    expect(progress[progress.length - 1]).toBe(1)
    const caption = fs.readFileSync(outputs.find((o) => o.endsWith('.txt'))!, 'utf8')
    expect(caption).toContain('Bagian penting — oleh kami')
    expect(caption).toContain('#podcast #tips')
    const srt = fs.readFileSync(outputs.find((o) => o.endsWith('.srt'))!, 'utf8')
    expect(srt.split('-->').length).toBeGreaterThan(2)
    expect(srt).toMatch(/^1\n00:00:00,\d{3} --> /)
  })

  it('banyak potongan jeda tetap sinkron (12 potongan)', async () => {
    const sil = Array.from({ length: 11 }, (_, i) => ({ start: i + 0.5, end: i + 1.0 }))
    const outputs = await exportClip({ source: src, probe: await probe(src), clip: { start: 0, end: 12, title: '', removeSilence: true }, segments: fakeSegments(), silences: sil, options: { ...DEFAULT_CLIP_EXPORT, quality: 'kecil', silenceMinGap: 0.3, silencePad: 0.05, showTitle: false, captionFile: false, thumbnail: false, exportSrt: false }, outDir: path.join(tmp, 'banyak'), baseName: 'banyak' })
    const info = await probe(outputs[0])
    // 11 jeda x (0,5 - 2x0,05) = 4,4 dtk dibuang dari 12 dtk.
    expect(info.duration).toBeGreaterThan(7.3)
    expect(info.duration).toBeLessThan(7.9)
  })

  it('pembatalan ekspor', async () => {
    const ctrl = new AbortController()
    const p = exportClip({ source: src, probe: await probe(src), clip: { start: 0, end: 12, title: 'X', removeSilence: false }, segments: fakeSegments(), options: { ...DEFAULT_CLIP_EXPORT, quality: 'tinggi' }, outDir: path.join(tmp, 'batal'), baseName: 'batal', signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 150)
    await expect(p).rejects.toThrow(/Dibatalkan/)
    expect(fs.existsSync(path.join(tmp, 'batal', 'batal.mp4'))).toBe(false)
  })

  it('smoke clipper (buang jeda, kata per kata, blur, judul) + frame untuk dicek visual', async () => {
    const work = path.join(tmp, 'smoke')
    const summary = await smokeClipper(work)
    expect(summary).toMatch(/Smoke AI Clipper OK/)
    const mp4 = path.join(work, 'hasil', '01-tips-jualan.mp4')
    const frame = path.join(os.tmpdir(), 'cct-clipper-frame.jpg')
    await extractFrame(mp4, 1.2, frame)
    expect(fs.existsSync(frame)).toBe(true)
  })

  it('pratinjau frame dengan gaya ekspor', async () => {
    const out = path.join(os.tmpdir(), 'cct-clipper-preview.jpg')
    await renderPreviewFrame({ source: src, probe: await probe(src), clip: { start: 4, end: 11, title: 'Pratinjau judul', removeSilence: false }, segments: fakeSegments(), options: DEFAULT_CLIP_EXPORT, at: 1.5, outFile: out })
    expect(fs.statSync(out).size).toBeGreaterThan(5000)
  })
})
