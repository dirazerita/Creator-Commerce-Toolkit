// Uji pipeline render Batch Video dengan FFmpeg sistem (tanpa Electron).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getPreset } from '@shared/constants'
import { initRuntime } from '../src/main/core/runtime'
import { extractFrame, probe, runFfmpeg } from '../src/main/core/ffmpeg'
import { closeDb, openDb } from '../src/main/core/db'
import { waitForJob } from '../src/main/core/jobs'
import { buildOverlayDoc, extractPreviewFrame, findSrt, probeVideos, renderPreview, renderVideo, renderVideoItem, writeChecklists } from '../src/main/modules/video/render'
import { registerVideoRunner, startVideoBatch } from '../src/main/modules/video/runner'
import { computeTiming } from '../src/main/modules/video/logic'
import { smokeVideo } from '../src/main/modules/video/smoke'
import { defaultVideoSettings, type VideoSettings } from '../src/main/modules/video/types'

process.env.CCT_FFMPEG_PATH = '/usr/local/bin/ffmpeg'
process.env.CCT_FFPROBE_PATH = '/usr/local/bin/ffprobe'

let tmp = ''
let landscape = ''
let noAudio = ''
let corrupt = ''
let logo = ''
const product = { id: 'sku:SRM-01', nama: 'Serum Vitamin C', harga: '89000', komisi: '10', link: 'https://contoh.link/srm', toko: 'Glow Store', sku: 'SRM-01' }

function baseSettings(patch: Partial<VideoSettings> = {}): VideoSettings {
  const s = defaultVideoSettings()
  s.quality = 'kecil'
  return { ...s, ...patch }
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-video-test-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: path.join(tmp, 'userdata'), isPackaged: false, appVersion: '0.0.0' })
  landscape = path.join(tmp, 'SRM-01 review produk.mp4')
  noAudio = path.join(tmp, 'tanpa audio.mp4')
  corrupt = path.join(tmp, 'rusak.mp4')
  logo = path.join(tmp, 'logo.png')
  await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', landscape])
  await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=25:duration=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an', noAudio])
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0x2563EB:s=300x120:d=1', '-vf', 'drawbox=x=10:y=10:w=280:h=100:color=white@0.9:t=8', '-frames:v', '1', logo])
  fs.writeFileSync(corrupt, Buffer.concat([Buffer.from('00000020667479706d703432', 'hex'), Buffer.alloc(4096, 7)]))
  fs.writeFileSync(
    path.join(tmp, 'SRM-01 review produk.srt'),
    '1\n00:00:00,000 --> 00:00:02,500\nIni subtitle pertama yang cukup panjang untuk dibungkus\n\n2\n00:00:02,600 --> 00:00:05,500\nKalimat kedua: harga hemat!\n',
    'utf8'
  )
}, 120_000)

afterAll(() => {
  try {
    closeDb()
  } catch {
    /* belum dibuka */
  }
  if (process.env.CCT_KEEP_TEST_OUTPUT !== '1') fs.rmSync(tmp, { recursive: true, force: true })
})

describe('video render: impor', () => {
  it('probe video, SRT yang cocok, dan video rusak', async () => {
    const res = await probeVideos([landscape, noAudio, corrupt], { deep: true })
    expect(res[0]).toMatchObject({ ok: true, width: 1280, height: 720, hasAudio: true })
    expect(res[0].srtPath).toBe(path.join(tmp, 'SRM-01 review produk.srt'))
    expect(res[1]).toMatchObject({ ok: true, hasAudio: false })
    expect(res[1].srtPath).toBeUndefined()
    expect(res[2].ok).toBe(false)
    expect(res[2].error).toBeTruthy()
    expect(findSrt(landscape, path.join(tmp, 'tidak-ada'))).toBe(path.join(tmp, 'SRM-01 review produk.srt'))
  })
})

describe('video render: per crop mode', () => {
  for (const mode of ['tengah', 'manual', 'blur'] as const) {
    it(`frame pratinjau crop ${mode} berukuran setengah preset`, async () => {
      const frame = await extractPreviewFrame({ path: landscape, time: 1, presetId: 'tiktok', crop: { mode, offsetX: 20, offsetY: 50, blurStrength: 40 } })
      const info = await probe(frame)
      expect(info.width).toBe(540)
      expect(info.height).toBe(960)
    })
  }
})

describe('video render: render penuh', () => {
  it('render TikTok dengan hook, logo, nama akun, SRT, kecepatan, dan potong', async () => {
    const out = path.join(tmp, 'out', 'full.mp4')
    const settings = baseSettings({ trimStart: 0.5, trimEnd: 0.5, speed: 1.25, loudnorm: true })
    settings.crop = { mode: 'blur', offsetX: 50, offsetY: 50, blurStrength: 50 }
    settings.hook = { ...settings.hook, enabled: true, template: 'Jangan beli {nama_produk} sebelum nonton sampai habis!\nHook kedua', durationSec: 0 }
    settings.account = { ...settings.account, enabled: true, text: '@glowstore' }
    settings.logo = { ...settings.logo, enabled: true, path: logo, position: 'kanan-atas', sizePercent: 22, opacity: 0.85 }
    settings.subtitle = { ...settings.subtitle, enabled: true }
    const info = await probe(landscape)
    const progress: number[] = []
    const r = await renderVideo({ input: landscape, probe: info, preset: getPreset('tiktok'), settings, product, index: 1, outputPath: out, srtPath: findSrt(landscape), onProgress: (p) => progress.push(p) })
    expect(r.hook).toBe('Jangan beli Serum Vitamin C sebelum nonton sampai habis!')
    expect(r.assUsed).toBe(true)
    expect(r.warnings).toEqual([])
    const o = await probe(out)
    expect(o).toMatchObject({ ok: true, width: 1080, height: 1920, hasAudio: true })
    expect(o.duration).toBeGreaterThan(3.8)
    expect(o.duration).toBeLessThan(4.3) // (6 - 1) / 1.25 = 4
    expect(progress.length).toBeGreaterThan(0)
    // Simpan frame untuk diperiksa visual (hook + subtitle pertama tampil di 0,6 detik).
    const frame = path.join(tmp, 'out', 'frame-full.jpg')
    await extractFrame(out, 0.6, frame)
    expect(fs.statSync(frame).size).toBeGreaterThan(10_000)
    if (process.env.CCT_KEEP_TEST_OUTPUT === '1') console.log('Frame uji:', frame)
  })

  it('video tanpa audio tetap dirender dengan trek audio senyap', async () => {
    const out = path.join(tmp, 'out', 'noaudio.mp4')
    const settings = baseSettings({ loudnorm: true, speed: 1.1 })
    settings.crop = { mode: 'tengah', offsetX: 50, offsetY: 50, blurStrength: 40 }
    settings.hook.enabled = false
    const info = await probe(noAudio)
    const r = await renderVideo({ input: noAudio, probe: info, preset: getPreset('square'), settings, index: 1, outputPath: out })
    expect(r.assUsed).toBe(false)
    const o = await probe(out)
    expect(o).toMatchObject({ ok: true, width: 1080, height: 1080, hasAudio: true })
    expect(o.duration).toBeGreaterThan(2.5)
    expect(o.duration).toBeLessThan(3)
  })

  it('crop manual ke landscape 16:9', async () => {
    const out = path.join(tmp, 'out', 'landscape.mp4')
    const settings = baseSettings()
    settings.crop = { mode: 'manual', offsetX: 0, offsetY: 30, blurStrength: 40 }
    const info = await probe(noAudio)
    await renderVideo({ input: noAudio, probe: info, preset: getPreset('landscape'), settings, index: 2, outputPath: out, maxSeconds: 2, fast: true })
    const o = await probe(out)
    expect(o).toMatchObject({ ok: true, width: 1920, height: 1080 })
    expect(o.duration).toBeLessThan(2.3)
  })

  it('dokumen ASS memuat hook terbungkus di area aman', () => {
    const settings = baseSettings()
    settings.hook.template = 'Ini hook yang sangat panjang sekali supaya harus dibungkus ke beberapa baris'
    const doc = buildOverlayDoc({ settings, preset: getPreset('tiktok'), index: 1, timing: computeTiming(10, settings) })
    expect(doc).not.toBeNull()
    expect(doc!.ass).toContain('\\N')
    expect(doc!.ass).toMatch(/\\pos\(540,\d+\)/)
  })
})

describe('video render: satu item & batch', () => {
  it('satu video ke dua platform: mp4, thumbnail, caption, nama unik', async () => {
    const settings = baseSettings()
    settings.presets = ['tiktok', 'shopee']
    settings.hook.template = 'Hook {nama_produk}'
    settings.thumbnail = { mode: 'detik', second: 1 }
    const root = path.join(tmp, 'item')
    const opts = { settings, dateStamp: '20261223' }
    const r1 = await renderVideoItem({ path: noAudio, index: 3, product }, opts, root)
    expect(r1.outputs.filter((o) => o.endsWith('.mp4'))).toHaveLength(2)
    expect(r1.outputs.filter((o) => o.endsWith('.jpg'))).toHaveLength(2)
    const txts = r1.outputs.filter((o) => o.endsWith('.txt'))
    expect(txts).toHaveLength(2)
    expect(path.basename(r1.outputs[0])).toBe('20261223_serum-vitamin-c_tiktok_003.mp4')
    expect(r1.outputs.some((o) => o.includes(`${path.sep}Shopee Video${path.sep}`))).toBe(true)
    const cap = fs.readFileSync(txts[0], 'utf8')
    expect(cap).toContain('Serum Vitamin C')
    expect(cap).toContain('#tiktokshop')
    expect(fs.readdirSync(path.join(root, 'TikTok')).some((f) => f.includes('.part.'))).toBe(false)
    const r2 = await renderVideoItem({ path: noAudio, index: 3, product }, opts, root)
    expect(path.basename(r2.outputs[0])).toBe('20261223_serum-vitamin-c_tiktok_003-2.mp4')
    const checklists = writeChecklists(root, settings.presets)
    expect(fs.readFileSync(checklists[0], 'utf8')).toContain('CHECKLIST POSTING')
  })

  it('video rusak gagal dengan pesan Indonesia', async () => {
    await expect(renderVideoItem({ path: corrupt, index: 1 }, { settings: baseSettings(), dateStamp: 'x' }, path.join(tmp, 'rusak'))).rejects.toThrow(/rusak|tidak terbaca|Tidak bisa membaca/i)
  })

  it('pratinjau 5 detik', async () => {
    const settings = baseSettings()
    settings.subtitle.enabled = true
    const r = await renderPreview({ path: landscape, presetId: 'reels', settings, product, index: 1, seconds: 3 })
    const o = await probe(r.path)
    expect(o).toMatchObject({ ok: true, width: 1080, height: 1920 })
    expect(o.duration).toBeLessThan(3.3)
  })

  it('batch lewat antrean: satu video rusak tidak menghentikan yang lain', async () => {
    await openDb(path.join(tmp, 'userdata', 'data.sqlite'))
    registerVideoRunner()
    const settings = baseSettings()
    settings.presets = ['tiktok']
    settings.checklist = true
    const job = startVideoBatch({
      videos: [{ path: noAudio, productId: product.id }, { path: corrupt }, { path: landscape }],
      products: [product],
      settings,
      outputDir: path.join(tmp, 'batch')
    })
    const done = await waitForJob(job.id, 300_000)
    expect(done.items.map((i) => i.status)).toEqual(['berhasil', 'gagal', 'berhasil'])
    expect(done.items[1].error).toMatch(/rusak|tidak terbaca|Tidak bisa membaca/i)
    expect(fs.existsSync(path.join(done.outputDir, 'TikTok', 'CHECKLIST-POSTING.txt'))).toBe(true)
    expect(fs.existsSync(path.join(done.outputDir, 'laporan-batch.csv'))).toBe(true)
    expect(path.basename(done.outputDir)).toMatch(/^Batch Video \d{4}-\d{2}-\d{2} \d{4}$/)
    // Batas paket gratis: lebih dari 5 video ditolak sebelum pekerjaan dibuat.
    expect(() => startVideoBatch({ videos: Array.from({ length: 6 }, () => ({ path: noAudio })), products: [], settings })).toThrow(/Paket Gratis/)
    expect(() => startVideoBatch({ videos: [{ path: noAudio }], products: [], settings: { ...settings, presets: [] } })).toThrow(/preset/)
  })

  it('smoke test modul video', async () => {
    const msg = await smokeVideo(path.join(tmp, 'smoke'))
    expect(msg).toMatch(/Batch Video OK/)
  })
})
