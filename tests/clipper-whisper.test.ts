import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { beforeAll, describe, expect, it } from 'vitest'
import { initRuntime } from '../src/main/core/runtime'
import { buildWhisperArgs, isSpecialToken, parseWhisperJson, parseWhisperProgress, runWhisper, transcribeFile, tokensToWords } from '../src/main/modules/clipper/whisper'
import { downloadFile, isModelReady, listModelStatus } from '../src/main/modules/clipper/models'

// Contoh keluaran `whisper-cli -oj -ojf` (format whisper.cpp v1.7.x), ditulis tangan untuk pengujian.
const WHISPER_FULL_JSON = String.raw`{
	"systeminfo": "AVX = 1 | AVX2 = 1 | AVX512 = 0 | FMA = 1 | NEON = 0 | ARM_FMA = 0 | F16C = 1 | FP16_VA = 0 | WASM_SIMD = 0 | SSE3 = 1 | SSSE3 = 1 | VSX = 0 | COREML = 0 | OPENVINO = 0 |",
	"model": {
		"type": "base",
		"multilingual": true,
		"vocab": 51865,
		"audio": {"ctx": 1500, "state": 512, "head": 8, "layer": 6},
		"text": {"ctx": 448, "state": 512, "head": 8, "layer": 6},
		"mels": 80,
		"ftype": 1
	},
	"params": {
		"model": "model.bin",
		"language": "id",
		"translate": false
	},
	"result": {
		"language": "id"
	},
	"transcription": [
		{
			"timestamps": {"from": "00:00:00,000", "to": "00:00:03,200"},
			"offsets": {"from": 0, "to": 3200},
			"text": " Halo semuanya, selamat datang.",
			"tokens": [
				{"text": "[_BEG_]", "timestamps": {"from": "00:00:00,000", "to": "00:00:00,000"}, "offsets": {"from": 0, "to": 0}, "id": 50364, "p": 0.98, "t_dtw": -1},
				{"text": " Hal", "timestamps": {"from": "00:00:00,000", "to": "00:00:00,320"}, "offsets": {"from": 0, "to": 320}, "id": 11005, "p": 0.91, "t_dtw": -1},
				{"text": "o", "timestamps": {"from": "00:00:00,320", "to": "00:00:00,500"}, "offsets": {"from": 320, "to": 500}, "id": 78, "p": 0.95, "t_dtw": -1},
				{"text": " semu", "timestamps": {"from": "00:00:00,600", "to": "00:00:01,000"}, "offsets": {"from": 600, "to": 1000}, "id": 12345, "p": 0.88, "t_dtw": -1},
				{"text": "anya", "timestamps": {"from": "00:00:01,000", "to": "00:00:01,400"}, "offsets": {"from": 1000, "to": 1400}, "id": 23456, "p": 0.9, "t_dtw": -1},
				{"text": ",", "timestamps": {"from": "00:00:01,400", "to": "00:00:01,450"}, "offsets": {"from": 1400, "to": 1450}, "id": 11, "p": 0.7, "t_dtw": -1},
				{"text": " selamat", "timestamps": {"from": "00:00:01,600", "to": "00:00:02,200"}, "offsets": {"from": 1600, "to": 2200}, "id": 34567, "p": 0.93, "t_dtw": -1},
				{"text": " datang", "timestamps": {"from": "00:00:02,200", "to": "00:00:03,000"}, "offsets": {"from": 2200, "to": 3000}, "id": 45678, "p": 0.97, "t_dtw": -1},
				{"text": ".", "timestamps": {"from": "00:00:03,000", "to": "00:00:03,100"}, "offsets": {"from": 3000, "to": 3100}, "id": 13, "p": 0.8, "t_dtw": -1},
				{"text": "[_TT_160]", "timestamps": {"from": "00:00:03,200", "to": "00:00:03,200"}, "offsets": {"from": 3200, "to": 3200}, "id": 50524, "p": 0.6, "t_dtw": -1}
			]
		},
		{
			"timestamps": {"from": "00:00:03,200", "to": "00:00:04,000"},
			"offsets": {"from": 3200, "to": 4000},
			"text": " [BLANK_AUDIO]",
			"tokens": []
		},
		{
			"timestamps": {"from": "00:00:04,000", "to": "00:00:07,500"},
			"offsets": {"from": 4000, "to": 7500},
			"text": " Hari ini kita bahas tips jualan.",
			"tokens": [
				{"text": "[_BEG_]", "offsets": {"from": 4000, "to": 4000}, "id": 50364, "p": 0.9},
				{"text": " Hari", "offsets": {"from": 4000, "to": 4400}, "id": 1, "p": 0.9},
				{"text": " ini", "offsets": {"from": 4400, "to": 4700}, "id": 2, "p": 0.9},
				{"text": " kita", "offsets": {"from": 4700, "to": 5100}, "id": 3, "p": 0.9},
				{"text": " bah", "offsets": {"from": 5100, "to": 5400}, "id": 4, "p": 0.9},
				{"text": "as", "offsets": {"from": 5400, "to": 5600}, "id": 5, "p": 0.9},
				{"text": " tips", "offsets": {"from": 5600, "to": 6000}, "id": 6, "p": 0.9},
				{"text": " jual", "offsets": {"from": 6100, "to": 6500}, "id": 7, "p": 0.9},
				{"text": "an", "offsets": {"from": 6500, "to": 6900}, "id": 8, "p": 0.9},
				{"text": ".", "offsets": {"from": 6900, "to": 7000}, "id": 9, "p": 0.9},
				{"text": "<|endoftext|>", "offsets": {"from": 7500, "to": 7500}, "id": 50257, "p": 0.9}
			]
		},
		{
			"timestamps": {"from": "00:00:07,500", "to": "00:00:09,000"},
			"offsets": {"from": 7500, "to": 9000},
			"text": " Tanpa token kata."
		}
	]
}`

let tmp = ''

beforeAll(() => {
  process.env.CCT_FFMPEG_PATH = '/usr/local/bin/ffmpeg'
  process.env.CCT_FFPROBE_PATH = '/usr/local/bin/ffprobe'
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-clipper-w-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: tmp, isPackaged: false, appVersion: '0.0.0' })
})

describe('parser JSON whisper.cpp', () => {
  it('mengenali token khusus', () => {
    expect(isSpecialToken('[_BEG_]')).toBe(true)
    expect(isSpecialToken('[_TT_160]')).toBe(true)
    expect(isSpecialToken('<|endoftext|>')).toBe(true)
    expect(isSpecialToken(' Halo')).toBe(false)
  })

  it('membuat segmen dan kata dari token (-ojf)', () => {
    const { segments, language } = parseWhisperJson(WHISPER_FULL_JSON)
    expect(language).toBe('id')
    expect(segments).toHaveLength(3) // [BLANK_AUDIO] dibuang
    const [a, b, c] = segments
    expect(a.text).toBe('Halo semuanya, selamat datang.')
    expect(a.start).toBe(0)
    expect(a.end).toBeCloseTo(3.2)
    expect(a.words!.map((w) => w.text)).toEqual(['Halo', 'semuanya,', 'selamat', 'datang.'])
    expect(a.words![0]).toMatchObject({ start: 0, end: 0.5 })
    expect(a.words![1].start).toBeCloseTo(0.6)
    expect(a.words![1].end).toBeCloseTo(1.45)
    expect(b.words!.map((w) => w.text)).toEqual(['Hari', 'ini', 'kita', 'bahas', 'tips', 'jualan.'])
    expect(b.words![5].start).toBeCloseTo(6.1)
    // Segmen tanpa token: kata dibagi proporsional.
    expect(c.words!.length).toBe(3)
    expect(c.words![0].start).toBeCloseTo(7.5)
    expect(c.words![2].end).toBeCloseTo(9)
    // Semua kata berurutan.
    for (const s of segments) for (let i = 1; i < s.words!.length; i++) expect(s.words![i].start).toBeGreaterThanOrEqual(s.words![i - 1].start)
  })

  it('format -oj sederhana (tanpa token) dan timestamps teks saja', () => {
    const json = JSON.stringify({ transcription: [{ timestamps: { from: '00:00:01,500', to: '00:00:04,000' }, text: ' Satu dua tiga' }] })
    const { segments } = parseWhisperJson(json)
    expect(segments[0].start).toBeCloseTo(1.5)
    expect(segments[0].end).toBeCloseTo(4)
    expect(segments[0].words).toHaveLength(3)
  })

  it('toleran terhadap karakter kontrol & koma sisa', () => {
    const bad = '{"transcription":[{"offsets":{"from":0,"to":1000},"text":" Tes\u0001 ok",},]}'
    const { segments } = parseWhisperJson(bad)
    expect(segments[0].text).toBe('Tes ok')
  })

  it('JSON rusak memberi pesan Bahasa Indonesia', () => {
    expect(() => parseWhisperJson('{bukan json')).toThrow(/tidak bisa dibaca/)
  })

  it('kata dengan token tanpa offset tetap punya waktu wajar', () => {
    const words = tokensToWords([{ text: ' a' }, { text: ' b' }], 2, 3)
    expect(words.map((w) => w.text)).toEqual(['a', 'b'])
    expect(words[0].start).toBe(2)
    expect(words[1].end).toBeGreaterThan(words[1].start)
  })
})

describe('pembungkus proses whisper', () => {
  it('membangun argumen', () => {
    const args = buildWhisperArgs({ model: 'model.bin', audio: 'audio.wav', language: 'id', outBase: 'hasil', threads: 3 })
    expect(args).toEqual(['-m', 'model.bin', '-f', 'audio.wav', '-l', 'id', '-oj', '-ojf', '-of', 'hasil', '-pp', '-t', '3'])
  })

  it('membaca progres', () => {
    expect(parseWhisperProgress('whisper_print_progress_callback: progress =  45%')).toBeCloseTo(0.45)
    expect(parseWhisperProgress('[00:00:30.000 --> 00:00:45.000]   halo', 90)).toBeCloseTo(0.5)
    expect(parseWhisperProgress('random line', 90)).toBeNull()
  })

  function fakeWhisper(dir: string, opts: { sleep?: number; fail?: boolean } = {}): string {
    const script = path.join(dir, 'fake-whisper.cjs')
    fs.writeFileSync(
      script,
      `#!/usr/bin/env node
const fs = require('fs')
const args = process.argv.slice(2)
fs.writeFileSync('args.txt', JSON.stringify(args))
const get = (k) => args[args.indexOf(k) + 1]
if (${opts.fail ? 'true' : 'false'}) { console.error('error: failed to load model'); process.exit(3) }
if (!fs.existsSync(get('-f'))) { console.error('error: input file not found'); process.exit(2) }
let p = 0
const tick = () => {
  p += 25
  process.stderr.write('whisper_print_progress_callback: progress = ' + p + '%\\n')
  if (p < 100) return setTimeout(tick, ${opts.sleep ?? 20})
  process.stdout.write('[00:00:00.000 --> 00:00:03.200]   Halo semuanya, selamat datang.\\n')
  fs.writeFileSync(get('-of') + '.json', ${JSON.stringify(WHISPER_FULL_JSON)})
}
tick()
`
    )
    fs.chmodSync(script, 0o755)
    return script
  }

  it('menjalankan binary palsu: progres naik & JSON terbaca lewat transcribeFile', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'fw-'))
    const bin = fakeWhisper(dir)
    const model = path.join(dir, 'ggml-test.bin')
    fs.writeFileSync(model, 'lmgg-model-palsu')
    // Audio uji 4 detik.
    const audio = path.join(dir, 'tes.wav')
    const { execFileSync } = await import('node:child_process')
    execFileSync('/usr/local/bin/ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', audio])
    const progress: [string, number][] = []
    const res = await transcribeFile(audio, { whisperPath: bin, modelPath: model, language: 'id', threads: 2, duration: 4, keepWorkDir: false, onProgress: (ph, p) => progress.push([ph, p]) })
    expect(res.segments).toHaveLength(3)
    expect(res.language).toBe('id')
    const wp = progress.filter((p) => p[0] === 'whisper').map((p) => p[1])
    expect(wp.length).toBeGreaterThanOrEqual(4)
    expect(wp[wp.length - 1]).toBe(1)
    expect(progress.some((p) => p[0] === 'audio')).toBe(true)
  })

  it('argumen relatif & bisa dibatalkan', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'fw-'))
    const bin = fakeWhisper(dir, { sleep: 2000 })
    fs.writeFileSync(path.join(dir, 'audio.wav'), 'x')
    const ctrl = new AbortController()
    const started = Date.now()
    const p = runWhisper(bin, buildWhisperArgs({ model: 'm.bin', audio: 'audio.wav', language: 'en', outBase: 'hasil', threads: 1 }), { cwd: dir, signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 300)
    await expect(p).rejects.toThrow(/Dibatalkan/)
    expect(Date.now() - started).toBeLessThan(1900)
    const args = JSON.parse(fs.readFileSync(path.join(dir, 'args.txt'), 'utf8')) as string[]
    expect(args).toContain('-ojf')
    expect(args[args.indexOf('-l') + 1]).toBe('en')
  })

  it('pesan error whisper dalam Bahasa Indonesia', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'fw-'))
    const bin = fakeWhisper(dir, { fail: true })
    await expect(runWhisper(bin, ['-m', 'x', '-f', 'y'], { cwd: dir })).rejects.toThrow(/model subtitle rusak/)
  })

  it('binary atau model tidak ada: pesan jelas', async () => {
    await expect(transcribeFile('x.mp4', { whisperPath: '', modelPath: 'x', language: 'id' })).rejects.toThrow(/whisper\.cpp tidak ditemukan/)
    await expect(transcribeFile('x.mp4', { whisperPath: process.execPath, modelPath: path.join(tmp, 'tidak-ada.bin'), language: 'id' })).rejects.toThrow(/belum diunduh/)
  })
})

describe('unduh model', () => {
  it('mengikuti redirect, progres, lanjut dari .part, dan status model', async () => {
    const payload = Buffer.alloc(300_000, 7)
    payload.write('lmgg', 0, 'latin1')
    const server = http.createServer((req, res) => {
      if (req.url === '/redir') {
        res.writeHead(302, { Location: '/file.bin' })
        return res.end()
      }
      if (req.url === '/html') {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        return res.end('<html>login</html>')
      }
      if (req.url === '/file.bin') {
        const range = req.headers.range?.match(/bytes=(\d+)-/)
        if (range) {
          const start = Number(range[1])
          res.writeHead(206, { 'Content-Length': payload.length - start, 'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}` })
          return res.end(payload.subarray(start))
        }
        res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' })
        return res.end(payload)
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as { port: number }).port
    try {
      const dir = fs.mkdtempSync(path.join(tmp, 'dl-'))
      const dest = path.join(dir, 'ggml-base.bin')
      // Sebagian file sudah ada (.part) -> dilanjutkan dengan Range.
      fs.writeFileSync(`${dest}.part`, payload.subarray(0, 100_000))
      const seen: number[] = []
      await downloadFile(`http://127.0.0.1:${port}/redir`, dest, { onProgress: (r) => seen.push(r) })
      expect(fs.readFileSync(dest).equals(payload)).toBe(true)
      expect(fs.existsSync(`${dest}.part`)).toBe(false)
      expect(seen[seen.length - 1]).toBe(payload.length)
      await expect(downloadFile(`http://127.0.0.1:${port}/html`, path.join(dir, 'x.bin'))).rejects.toThrow(/halaman web/)
      await expect(downloadFile(`http://127.0.0.1:${port}/tidak-ada`, path.join(dir, 'y.bin'))).rejects.toThrow(/404/)
      expect(isModelReady(dest, 0.2)).toBe(true)
      const status = listModelStatus(dir)
      expect(status.find((s) => s.file === 'ggml-base.bin')?.downloaded).toBe(false) // terlalu kecil untuk model asli
    } finally {
      server.close()
    }
  })
})
