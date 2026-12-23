#!/usr/bin/env node
// Alat lisensi Creator Commerce Toolkit (Ed25519).
//
//   node tools/license-keygen.mjs init
//       Membuat pasangan kunci baru di folder license-keys/ (JANGAN di-commit, sudah di .gitignore)
//       dan menulis kunci publik ke src/main/core/license-public-key.ts.
//       Kunci privat juga dicetak dalam format sodium (64 byte, base64) untuk server PHP.
//
//   node tools/license-keygen.mjs issue --plan pro --device <ID-PERANGKAT> [--code KODE] [--months 12] [--name "Nama"] [--max 1]
//       Menerbitkan token lisensi offline untuk satu perangkat (aktivasi manual oleh admin).
//
//   node tools/license-keygen.mjs code --plan pro [--count 10]
//       Membuat kode lisensi acak (untuk diisi ke database server).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const keyDir = path.join(root, 'license-keys')
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function args() {
  const out = {}
  const a = process.argv.slice(3)
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2)
      const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : 'true'
      out[k] = v
    }
  }
  return out
}

function loadPrivate() {
  const file = process.env.CCT_LICENSE_PRIVATE_KEY_FILE || path.join(keyDir, 'private-seed.b64')
  if (!fs.existsSync(file)) {
    console.error(`Kunci privat tidak ditemukan: ${file}\nJalankan dulu: node tools/license-keygen.mjs init`)
    process.exit(1)
  }
  const seed = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64')
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' })
}

export function randomCode(plan) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(16)
  let s = ''
  for (let i = 0; i < 16; i++) s += alphabet[bytes[i] % alphabet.length]
  const prefix = plan === 'studio' ? 'CCTS' : 'CCTP'
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`
}

const cmd = process.argv[2]
if (cmd === 'init') {
  fs.mkdirSync(keyDir, { recursive: true })
  const seedFile = path.join(keyDir, 'private-seed.b64')
  if (fs.existsSync(seedFile) && !args().force) {
    console.error('Kunci sudah ada. Tambahkan --force untuk membuat ulang (lisensi lama akan tidak berlaku).')
    process.exit(1)
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(PKCS8_PREFIX.length)
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(SPKI_PREFIX.length)
  fs.writeFileSync(seedFile, seed.toString('base64') + '\n', { mode: 0o600 })
  fs.writeFileSync(path.join(keyDir, 'sodium-secret-key.b64'), Buffer.concat([seed, pub]).toString('base64') + '\n', { mode: 0o600 })
  fs.writeFileSync(path.join(keyDir, 'public-key.b64'), pub.toString('base64') + '\n')
  const ts = `// Kunci publik Ed25519 untuk memverifikasi token lisensi secara offline.
// Dibuat oleh: node tools/license-keygen.mjs init
// Bisa diganti saat build lewat variabel lingkungan MAIN_VITE_LICENSE_PUBLIC_KEY.
export const LICENSE_PUBLIC_KEY_B64 = '${pub.toString('base64')}'
`
  fs.writeFileSync(path.join(root, 'src', 'main', 'core', 'license-public-key.ts'), ts)
  console.log('Kunci baru dibuat di license-keys/.')
  console.log('Kunci publik (untuk aplikasi):', pub.toString('base64'))
  console.log('Simpan license-keys/sodium-secret-key.b64 di server (config.local.php), JANGAN dibagikan.')
} else if (cmd === 'issue') {
  const a = args()
  const plan = a.plan === 'studio' ? 'studio' : 'pro'
  if (!a.device) {
    console.error('Wajib: --device <ID perangkat dari halaman Lisensi aplikasi>')
    process.exit(1)
  }
  const months = Number(a.months ?? 12)
  const now = new Date()
  const until = new Date(now)
  until.setMonth(until.getMonth() + months)
  const payload = {
    v: 1,
    code: a.code ?? randomCode(plan),
    plan,
    deviceId: a.device,
    maxDevices: Number(a.max ?? (plan === 'studio' ? 3 : 1)),
    issuedAt: now.toISOString(),
    updatesUntil: until.toISOString(),
    ...(a.name ? { name: a.name } : {})
  }
  const body = b64url(Buffer.from(JSON.stringify(payload)))
  const sig = crypto.sign(null, Buffer.from(body), loadPrivate())
  console.log(`${body}.${b64url(sig)}`)
} else if (cmd === 'code') {
  const a = args()
  const n = Number(a.count ?? 1)
  for (let i = 0; i < n; i++) console.log(randomCode(a.plan === 'studio' ? 'studio' : 'pro'))
} else {
  console.log('Perintah: init | issue | code. Lihat komentar di atas file ini.')
}
