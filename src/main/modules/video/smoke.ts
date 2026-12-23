// Smoke test Modul Batch Video tanpa UI (dipanggil CI di aplikasi Windows terpaket). Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import { runFfmpeg, probe } from '../../core/ffmpeg'
import { renderVideoItem } from './render'
import { defaultVideoSettings, type VideoJobOptions } from './types'

export async function smokeVideo(workDir: string): Promise<string> {
  fs.mkdirSync(workDir, { recursive: true })
  const src = path.join(workDir, 'uji-video.mp4')
  const logo = path.join(workDir, 'logo-uji.png')
  const srt = path.join(workDir, 'uji-video.srt')

  await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src], { cwd: workDir })
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0xEA580C:s=320x120:d=1', '-frames:v', '1', logo], { cwd: workDir })
  fs.writeFileSync(srt, '1\n00:00:00,200 --> 00:00:01,500\nHalo, ini subtitle uji\n\n2\n00:00:01,600 --> 00:00:02,900\nSubtitle kedua tampil\n', 'utf8')

  const settings = defaultVideoSettings()
  settings.presets = ['tiktok']
  settings.crop.mode = 'blur'
  settings.loudnorm = true
  settings.hook = { ...settings.hook, enabled: true, template: 'Hook uji {nama_produk}' }
  settings.logo = { ...settings.logo, enabled: true, path: logo }
  settings.subtitle = { ...settings.subtitle, enabled: true, srtFolder: '' }
  settings.thumbnail = { mode: 'tengah', second: 1 }
  settings.caption.enabled = true
  const options: VideoJobOptions = { settings, dateStamp: '20260101' }
  const outRoot = path.join(workDir, 'hasil')
  const product = { id: 'sku:UJI-1', nama: 'Produk Uji', harga: '89000', komisi: '10', link: 'https://contoh.link/uji', toko: 'Toko Uji', sku: 'UJI-1' }

  const r = await renderVideoItem({ path: src, index: 1, product }, options, outRoot)
  const mp4 = r.outputs.find((o) => o.endsWith('.mp4'))
  const jpg = r.outputs.find((o) => o.endsWith('.jpg'))
  const txt = r.outputs.find((o) => o.endsWith('.txt'))
  if (!mp4) throw new Error('Smoke video: file MP4 hasil tidak ada.')
  const info = await probe(mp4)
  if (!info.ok) throw new Error(`Smoke video: hasil tidak terbaca (${info.error ?? '-'}).`)
  if (info.width !== 1080 || info.height !== 1920) throw new Error(`Smoke video: resolusi ${info.width}x${info.height}, seharusnya 1080x1920.`)
  if (!(info.duration > 2)) throw new Error(`Smoke video: durasi ${info.duration} detik terlalu pendek.`)
  if (!info.hasAudio) throw new Error('Smoke video: hasil tidak punya audio.')
  if (!jpg || !fs.existsSync(jpg) || fs.statSync(jpg).size < 1000) throw new Error('Smoke video: thumbnail tidak dibuat.')
  if (!txt || !fs.existsSync(txt)) throw new Error('Smoke video: file caption tidak dibuat.')
  const caption = fs.readFileSync(txt, 'utf8')
  if (!caption.includes('Produk Uji') || !/#affiliate/i.test(caption)) throw new Error('Smoke video: isi caption tidak sesuai.')
  return `Batch Video OK: ${path.basename(mp4)} ${info.width}x${info.height}, ${info.duration.toFixed(1)} detik, thumbnail & caption dibuat.`
}
