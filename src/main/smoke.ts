// Smoke test tanpa UI: dijalankan CI di dalam aplikasi Windows yang sudah dipaket
//   "Creator Commerce Toolkit.exe" --smoke-test --smoke-out=hasil.json
// Memastikan FFmpeg, ffprobe, sharp, SheetJS, SQLite, dan (bila ada) whisper.cpp berjalan di PC Windows.
import fs from 'node:fs'
import path from 'node:path'
import { runtime } from './core/runtime'
import { ffmpegVersion } from './core/ffmpeg'
import { kvGet, kvSet } from './core/db'
import { getLicenseState } from './core/license'
import { smokeVideo } from './modules/video/smoke'
import { smokeClipper } from './modules/clipper/smoke'
import { smokeSeller } from './modules/seller/smoke'

interface StepResult {
  name: string
  ok: boolean
  detail: string
  ms: number
}

export async function runSmokeTest(): Promise<number> {
  const outArg = process.argv.find((a) => a.startsWith('--smoke-out='))
  const outFile = outArg ? outArg.slice('--smoke-out='.length) : path.join(process.cwd(), 'smoke-result.json')
  const work = path.join(runtime().tempDir, `smoke-${Date.now()}`)
  fs.mkdirSync(work, { recursive: true })
  const results: StepResult[] = []
  const writeReport = (done: boolean) => {
    const ok = done && results.every((r) => r.ok)
    try {
      fs.mkdirSync(path.dirname(outFile), { recursive: true })
      fs.writeFileSync(outFile, JSON.stringify({ ok, done, version: runtime().appVersion, platform: `${process.platform}-${process.arch}`, electron: process.versions.electron, results }, null, 2))
    } catch (err) {
      console.error('Gagal menulis hasil smoke test', err)
    }
    return ok
  }
  const step = async (name: string, fn: () => Promise<string>) => {
    results.push({ name: `${name} (berjalan)`, ok: false, detail: 'sedang berjalan', ms: 0 })
    writeReport(false)
    results.pop()
    const t = Date.now()
    try {
      const detail = await fn()
      results.push({ name, ok: true, detail, ms: Date.now() - t })
      console.log(`[smoke] OK   ${name}: ${detail}`)
    } catch (err) {
      const detail = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)
      results.push({ name, ok: false, detail, ms: Date.now() - t })
      console.error(`[smoke] GAGAL ${name}: ${detail}`)
    }
  }

  await step('runtime', async () => {
    const r = runtime()
    for (const p of [r.ffmpegPath, r.ffprobePath]) if (path.isAbsolute(p) && !fs.existsSync(p)) throw new Error(`Binary tidak ada: ${p}`)
    if (!fs.existsSync(path.join(r.fontsDir, 'Inter-Bold.otf'))) throw new Error(`Font tidak ada di ${r.fontsDir}`)
    return `ffmpeg=${r.ffmpegPath}; fonts=${r.fontsDir}; whisper=${r.whisperPath || '(tidak ada)'}`
  })
  await step('ffmpeg', () => ffmpegVersion())
  await step('sqlite', async () => {
    kvSet('smoke', { ok: true })
    if (!kvGet<{ ok?: boolean }>('smoke', {}).ok) throw new Error('kv gagal dibaca')
    return `lisensi=${getLicenseState().plan}`
  })
  await step('video', () => smokeVideo(path.join(work, 'video')))
  await step('clipper', () => smokeClipper(path.join(work, 'clipper')))
  await step('seller', () => smokeSeller(path.join(work, 'seller')))

  const ok = writeReport(true)
  if (ok) fs.rmSync(work, { recursive: true, force: true })
  return ok ? 0 : 1
}
