// Smoke test Modul AI Clipper tanpa UI (dipanggil CI di dalam aplikasi Windows terpaket). Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import type { Segment } from '@shared/subtitle'
import { detectSilence, probe, runFfmpeg, runProcess } from '../../core/ffmpeg'
import { runtime } from '../../core/runtime'
import { exportClip } from './render'
import { DEFAULT_CLIP_EXPORT, type ClipExportOptions } from './shared'
import { transcribeFile } from './whisper'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Smoke clipper gagal: ${msg}`)
}

/** Video uji 12 detik: testsrc2 + nada 440 Hz dengan dua jeda senyap (3–4,5 dtk dan 7–8,2 dtk). */
export async function makeTestVideo(file: string, seconds = 12): Promise<void> {
  await runFfmpeg(
    [
      '-f', 'lavfi', '-i', `testsrc2=size=1280x720:rate=30:duration=${seconds}`,
      '-f', 'lavfi', '-i', `aevalsrc='if(between(t,3,4.5)+between(t,7,8.2),0,0.4*sin(2*PI*440*t))':s=48000:d=${seconds}`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file
    ],
    { duration: seconds }
  )
}

export function fakeSegments(): Segment[] {
  return [
    { id: 's1', start: 0.2, end: 2.9, text: 'Halo semuanya selamat datang di podcast kami.' },
    { id: 's2', start: 4.6, end: 6.9, text: 'Hari ini kita bahas tips jualan online.' },
    { id: 's3', start: 8.3, end: 11.8, text: 'Simak sampai habis supaya tidak ketinggalan ya.' }
  ]
}

export async function smokeClipper(workDir: string): Promise<string> {
  fs.mkdirSync(workDir, { recursive: true })
  const src = path.join(workDir, 'sumber clipper.mp4')
  await makeTestVideo(src)
  const info = await probe(src)
  assert(info.ok && info.hasAudio, 'video uji tidak terbaca')

  const silences = await detectSilence(src, { noiseDb: -40, minDuration: 0.5, total: info.duration })
  assert(silences.length >= 2, `jeda yang terdeteksi ${silences.length}, seharusnya 2`)
  assert(silences.some((s) => s.start > 2.7 && s.start < 3.3) && silences.some((s) => s.start > 6.7 && s.start < 7.3), 'posisi jeda tidak sesuai')

  const options: ClipExportOptions = { ...DEFAULT_CLIP_EXPORT, layout: 'blur', burnSubtitle: true, subtitleMode: 'kata', showTitle: true, quality: 'kecil' }
  const outDir = path.join(workDir, 'hasil')
  const outputs = await exportClip({
    source: src,
    probe: info,
    clip: { start: 0, end: 12, title: 'Tips jualan online', removeSilence: true },
    segments: fakeSegments(),
    silences,
    options,
    outDir,
    baseName: '01-tips-jualan'
  })
  const mp4 = outputs.find((o) => o.endsWith('.mp4'))
  assert(mp4 && fs.existsSync(mp4), 'file MP4 klip tidak dibuat')
  const out = await probe(mp4)
  assert(out.ok && out.width === 1080 && out.height === 1920, `resolusi hasil ${out.width}x${out.height}, seharusnya 1080x1920`)
  // Dua jeda (1,5 + 1,2 dtk) dibuang dikurangi bantalan: hasil sekitar 9,5–10 detik.
  assert(out.duration > 8.8 && out.duration < 10.6, `durasi hasil ${out.duration.toFixed(2)} detik tidak wajar`)
  assert(out.hasAudio, 'hasil tidak memiliki audio')
  for (const ext of ['.srt', '.jpg', '.txt']) assert(outputs.some((o) => o.endsWith(ext) && fs.existsSync(o)), `file ${ext} tidak dibuat`)
  const srt = fs.readFileSync(outputs.find((o) => o.endsWith('.srt'))!, 'utf8')
  assert(/-->/.test(srt) && /Halo/.test(srt), 'isi SRT kosong')

  const parts = [`klip 1080x1920 ${out.duration.toFixed(1)} dtk, ${silences.length} jeda terdeteksi`]

  const wp = runtime().whisperPath
  if (wp && fs.existsSync(wp)) {
    const r = await runProcess(wp, ['--help']).catch((err: Error & { message: string }) => ({ stdout: '', stderr: err.message }))
    const text = `${r.stdout}\n${r.stderr}`
    assert(/usage|options|-m\s|--model/i.test(text), 'whisper.cpp tidak bisa dijalankan (--help)')
    parts.push('whisper.cpp dapat dijalankan')
    const model = process.env.CCT_SMOKE_WHISPER_MODEL
    const audio = process.env.CCT_SMOKE_AUDIO
    if (model && audio && fs.existsSync(model) && fs.existsSync(audio)) {
      const ai = await probe(audio)
      const res = await transcribeFile(audio, { whisperPath: wp, modelPath: model, language: process.env.CCT_SMOKE_LANG || 'auto', duration: ai.duration || undefined })
      assert(res.segments.some((s) => s.text.trim().length > 0), 'transkripsi tidak menghasilkan segmen')
      parts.push(`transkripsi ${res.segments.length} segmen`)
    }
  } else {
    parts.push('whisper.cpp tidak ditemukan (dilewati)')
  }
  return `Smoke AI Clipper OK: ${parts.join('; ')}.`
}
