// Laporan error anonim: HANYA dikirim bila pengguna mengizinkan di Pengaturan dan alamat penerima diisi.
// Isi laporan: versi, sistem operasi, dan pesan error dengan path/nama file dihapus.
import os from 'node:os'
import { getSettings } from './settings'
import { runtime } from './runtime'

export function sanitizeErrorText(text: string): string {
  return text
    .replace(/[A-Za-z]:\\[^\s'"]+/g, '<path>')
    .replace(/\/(?:home|Users|tmp|var|mnt)\/[^\s'"]+/g, '<path>')
    .replace(new RegExp(os.userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<user>')
    .slice(0, 4000)
}

let lastSent = 0

export async function sendErrorReport(err: unknown, context: string): Promise<void> {
  try {
    const s = getSettings()
    if (!s.anonymousErrorReport || !/^https:\/\//i.test(s.errorReportUrl)) return
    if (Date.now() - lastSent < 60_000) return
    lastSent = Date.now()
    const message = err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err)
    await fetch(s.errorReportUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'creator-commerce-toolkit', version: runtime().appVersion, os: `${process.platform}-${process.arch}-${os.release()}`, context, message: sanitizeErrorText(message) })
    })
  } catch {
    /* laporan bersifat opsional */
  }
}

export function installErrorReporter(): void {
  process.on('uncaughtException', (err) => {
    console.error('uncaughtException', err)
    void sendErrorReport(err, 'uncaughtException')
  })
  process.on('unhandledRejection', (err) => {
    console.error('unhandledRejection', err)
    void sendErrorReport(err, 'unhandledRejection')
  })
}
