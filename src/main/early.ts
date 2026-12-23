// Dimuat paling awal (sebelum modul lain). Pada mode --smoke-test, error saat memuat modul ditulis ke file hasil
// dan aplikasi keluar, alih-alih menampilkan dialog error yang menunggu klik.
import fs from 'node:fs'

const isSmoke = process.argv.includes('--smoke-test')

function writeFatal(err: unknown): void {
  const outArg = process.argv.find((a) => a.startsWith('--smoke-out='))
  if (!outArg) return
  try {
    const detail = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)
    fs.writeFileSync(outArg.slice('--smoke-out='.length), JSON.stringify({ ok: false, done: true, fatal: detail, results: [] }, null, 2))
  } catch {
    /* abaikan */
  }
}

if (isSmoke) {
  console.log('[smoke] proses utama dimulai', process.versions.electron, process.platform, process.arch)
  process.on('uncaughtException', (err) => {
    console.error('[smoke] uncaughtException', err)
    writeFatal(err)
    process.exit(4)
  })
  process.on('unhandledRejection', (err) => {
    console.error('[smoke] unhandledRejection', err)
    writeFatal(err)
    process.exit(5)
  })
}

if (isSmoke) {
  setTimeout(() => {
    console.error('[smoke] waktu habis (9 menit)')
    writeFatal(new Error('Smoke test melewati batas waktu 9 menit'))
    process.exit(3)
  }, 9 * 60_000).unref()
}
