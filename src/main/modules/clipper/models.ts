// Model whisper.cpp: status & unduh saat pertama dipakai (tidak dibundel ke installer).
// Tidak mengimpor electron agar bisa diuji di Node biasa.
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import type { WhisperModelSize } from '@shared/types'
import { WHISPER_MODELS, WHISPER_MODEL_BASE_URL } from '@shared/constants'
import { UserError } from '@shared/errors'
import { AbortedError } from '../../core/ffmpeg'
import type { ModelStatus } from './shared'

export function modelInfo(size: WhisperModelSize) {
  return WHISPER_MODELS.find((m) => m.size === size) ?? WHISPER_MODELS[1]
}

export function modelFilePath(modelsDir: string, size: WhisperModelSize): string {
  return path.join(modelsDir, modelInfo(size).file)
}

/** Model dianggap siap bila ukurannya wajar (minimal 60% dari perkiraan). */
export function isModelReady(file: string, approxMb: number): boolean {
  try {
    const st = fs.statSync(file)
    return st.isFile() && st.size >= approxMb * 1_000_000 * 0.6
  } catch {
    return false
  }
}

export function listModelStatus(modelsDir: string): ModelStatus[] {
  return WHISPER_MODELS.map((m) => {
    const p = path.join(modelsDir, m.file)
    let sizeMb = 0
    try {
      sizeMb = Math.round(fs.statSync(p).size / 1_000_000)
    } catch {
      /* belum ada */
    }
    return { ...m, path: p, sizeMb, downloaded: isModelReady(p, m.approxMb) }
  })
}

export interface DownloadOptions {
  signal?: AbortSignal
  onProgress?: (received: number, total: number) => void
  /** Perkiraan ukuran (byte) untuk pemeriksaan kewajaran. */
  expectedBytes?: number
  maxRedirects?: number
  timeoutMs?: number
}

function friendlyHttp(status: number): string {
  if (status === 404) return 'File model tidak ditemukan di server (HTTP 404).'
  if (status === 401 || status === 403) return `Server menolak unduhan model (HTTP ${status}). Coba lagi nanti.`
  if (status === 429) return 'Server sedang membatasi unduhan (HTTP 429). Tunggu beberapa menit lalu coba lagi.'
  if (status >= 500) return `Server model sedang bermasalah (HTTP ${status}). Coba lagi nanti.`
  return `Unduhan model gagal (HTTP ${status}).`
}

/**
 * Unduh file lewat HTTPS (mengikuti redirect) ke `<dest>.part`, lalu ganti nama setelah lengkap.
 * Melanjutkan unduhan bila `.part` sudah ada dan server mendukung Range.
 */
export function downloadFile(url: string, dest: string, opts: DownloadOptions = {}): Promise<string> {
  const part = `${dest}.part`
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const maxRedirects = opts.maxRedirects ?? 10
  return new Promise<string>((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new AbortedError())
    let finished = false
    let currentReq: http.ClientRequest | null = null
    const fail = (err: Error) => {
      if (finished) return
      finished = true
      opts.signal?.removeEventListener('abort', onAbort)
      reject(err)
    }
    const onAbort = () => {
      currentReq?.destroy(new AbortedError())
      fail(new AbortedError())
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    const request = (u: string, redirects: number) => {
      let parsed: URL
      try {
        parsed = new URL(u)
      } catch {
        return fail(new UserError('Alamat unduhan model tidak valid.'))
      }
      const lib = parsed.protocol === 'http:' ? http : parsed.protocol === 'https:' ? https : null
      if (!lib) return fail(new UserError('Alamat unduhan model tidak valid.'))
      let existing = 0
      try {
        existing = fs.statSync(part).size
      } catch {
        existing = 0
      }
      const headers: Record<string, string> = { 'User-Agent': 'CreatorCommerceToolkit', Accept: '*/*' }
      if (existing > 0) headers.Range = `bytes=${existing}-`
      const req = lib.get(parsed, { headers, timeout: opts.timeoutMs ?? 30000 }, (res) => {
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          if (redirects >= maxRedirects) return fail(new UserError('Terlalu banyak pengalihan saat mengunduh model.'))
          return request(new URL(res.headers.location, parsed).toString(), redirects + 1)
        }
        if (status === 416 && existing > 0) {
          // Rentang tidak valid: file .part mungkin sudah lengkap atau rusak. Mulai ulang.
          res.resume()
          try {
            fs.rmSync(part, { force: true })
          } catch {
            /* abaikan */
          }
          return request(u, redirects + 1)
        }
        if (status !== 200 && status !== 206) {
          res.resume()
          return fail(new UserError(friendlyHttp(status)))
        }
        const ctype = String(res.headers['content-type'] ?? '')
        if (/text\/html/i.test(ctype)) {
          res.resume()
          return fail(new UserError('Server mengirim halaman web, bukan file model. Periksa koneksi (mungkin perlu login Wi-Fi/proxy) lalu coba lagi.'))
        }
        const append = status === 206 && existing > 0
        if (!append) existing = 0
        const len = Number(res.headers['content-length'] ?? 0)
        const total = len > 0 ? len + existing : opts.expectedBytes ?? 0
        if (opts.expectedBytes && len > 0 && total < opts.expectedBytes * 0.5) {
          res.resume()
          return fail(new UserError('Ukuran file model dari server tidak wajar. Coba lagi nanti.'))
        }
        let received = existing
        let lastEmit = 0
        const out = fs.createWriteStream(part, { flags: append ? 'a' : 'w' })
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          const now = Date.now()
          if (now - lastEmit > 250) {
            lastEmit = now
            opts.onProgress?.(received, total)
          }
        })
        res.on('error', (err) => {
          out.destroy()
          fail(err)
        })
        res.on('aborted', () => {
          out.destroy()
          fail(new Error('Koneksi terputus saat mengunduh model (network).'))
        })
        out.on('error', (err) => {
          res.destroy()
          fail(err)
        })
        out.on('finish', () => {
          if (finished) return
          if (len > 0 && received < total) return fail(new Error('Koneksi terputus saat mengunduh model (network). Klik unduh lagi untuk melanjutkan.'))
          if (opts.expectedBytes && received < opts.expectedBytes * 0.5) return fail(new UserError('File model yang diunduh terlalu kecil (tidak lengkap). Coba unduh lagi.'))
          try {
            const fd = fs.openSync(part, 'r')
            const head = Buffer.alloc(16)
            fs.readSync(fd, head, 0, 16, 0)
            fs.closeSync(fd)
            const s = head.toString('latin1').trimStart()
            if (s.startsWith('<') || s.startsWith('{')) {
              fs.rmSync(part, { force: true })
              return fail(new UserError('File yang diunduh bukan model whisper (kemungkinan halaman error). Coba lagi.'))
            }
            fs.renameSync(part, dest)
          } catch (err) {
            return fail(err as Error)
          }
          opts.onProgress?.(received, received)
          finished = true
          opts.signal?.removeEventListener('abort', onAbort)
          resolve(dest)
        })
        res.pipe(out)
      })
      currentReq = req
      req.on('timeout', () => req.destroy(new Error('ETIMEDOUT: server model tidak merespons')))
      req.on('error', (err) => {
        if (opts.signal?.aborted) return fail(new AbortedError())
        fail(err)
      })
    }
    request(url, 0)
  })
}

export async function downloadModel(modelsDir: string, size: WhisperModelSize, opts: Omit<DownloadOptions, 'expectedBytes'> & { baseUrl?: string } = {}): Promise<string> {
  const info = modelInfo(size)
  const dest = path.join(modelsDir, info.file)
  if (isModelReady(dest, info.approxMb)) return dest
  const url = (opts.baseUrl ?? WHISPER_MODEL_BASE_URL) + info.file
  await downloadFile(url, dest, { ...opts, expectedBytes: info.approxMb * 1_000_000 })
  if (!isModelReady(dest, info.approxMb)) {
    try {
      fs.rmSync(dest, { force: true })
    } catch {
      /* abaikan */
    }
    throw new UserError('File model yang diunduh tidak lengkap. Coba unduh lagi.')
  }
  return dest
}

export function deleteModel(modelsDir: string, size: WhisperModelSize): void {
  const p = modelFilePath(modelsDir, size)
  for (const f of [p, `${p}.part`]) {
    try {
      fs.rmSync(f, { force: true })
    } catch {
      /* abaikan */
    }
  }
}
