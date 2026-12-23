// Lisensi: aktivasi online sekali, token tersimpan lokal dan diverifikasi offline (Ed25519).
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import type { FreeLimits, LicensePayload, LicenseState, Plan } from '@shared/types'
import { FAIR_USE_LIMIT, FREE_LIMITS, PLAN_DEVICES } from '@shared/constants'
import { UserError } from '@shared/errors'
import { kvDelete, kvGet, kvSet } from './db'
import { LICENSE_PUBLIC_KEY_B64 } from './license-public-key'
import { runtime } from './runtime'

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

function publicKeyB64(): string {
  const fromEnv = import.meta.env?.MAIN_VITE_LICENSE_PUBLIC_KEY
  if (fromEnv && fromEnv.length > 20) return fromEnv
  // Override lewat variabel lingkungan hanya untuk pengembangan/tes, tidak berlaku di aplikasi terpasang.
  if (!runtime().isPackaged && process.env.CCT_LICENSE_PUBLIC_KEY) return process.env.CCT_LICENSE_PUBLIC_KEY
  return LICENSE_PUBLIC_KEY_B64
}

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

let cachedDeviceId = ''

/** ID perangkat: hash dari MachineGuid Windows (atau identitas mesin lain), tidak berisi data pribadi. */
export function getDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId
  let raw = ''
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true })
      raw = out.match(/MachineGuid\s+REG_SZ\s+([\w-]+)/i)?.[1] ?? ''
    } else if (process.platform === 'linux') {
      raw = fs.readFileSync('/etc/machine-id', 'utf8').trim()
    } else if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8' })
      raw = out.match(/"IOPlatformUUID" = "([^"]+)"/)?.[1] ?? ''
    }
  } catch {
    /* pakai cadangan */
  }
  if (!raw) {
    const stored = kvGet<string>('deviceFallback', '')
    raw = stored || `${os.hostname()}|${os.cpus()[0]?.model ?? ''}|${crypto.randomUUID()}`
    if (!stored) kvSet('deviceFallback', raw)
  }
  const hash = crypto.createHash('sha256').update(`cct-device|${raw}`).digest('hex').toUpperCase()
  cachedDeviceId = `${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}`
  return cachedDeviceId
}

export function verifyToken(token: string, publicKeyBase64 = publicKeyB64()): LicensePayload {
  const parts = token.trim().split('.')
  if (parts.length !== 2) throw new UserError('Format token lisensi tidak valid.')
  const [body, sig] = parts
  const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(publicKeyBase64, 'base64')]), format: 'der', type: 'spki' })
  const ok = crypto.verify(null, Buffer.from(body), key, b64urlDecode(sig))
  if (!ok) throw new UserError('Tanda tangan lisensi tidak valid. Pastikan token disalin lengkap.')
  let payload: LicensePayload
  try {
    payload = JSON.parse(b64urlDecode(body).toString('utf8')) as LicensePayload
  } catch {
    throw new UserError('Isi token lisensi rusak.')
  }
  if (payload.v !== 1 || (payload.plan !== 'pro' && payload.plan !== 'studio')) throw new UserError('Versi atau paket lisensi tidak dikenal.')
  return payload
}

interface StoredLicense {
  token: string
}

export function getLicenseState(): LicenseState {
  const deviceId = getDeviceId()
  const stored = kvGet<StoredLicense | null>('license', null)
  const free: LicenseState = { plan: 'gratis', active: false, deviceId, updatesExpired: false, maxDevices: PLAN_DEVICES.gratis }
  if (!stored?.token) return free
  try {
    const p = verifyToken(stored.token)
    if (p.deviceId !== deviceId) {
      return { ...free, message: 'Lisensi tersimpan untuk perangkat lain. Aktifkan ulang di PC ini.' }
    }
    const until = new Date(p.updatesUntil).getTime()
    const daysLeft = Math.ceil((until - Date.now()) / 86_400_000)
    return {
      plan: p.plan,
      active: true,
      code: maskCode(p.code),
      deviceId,
      updatesUntil: p.updatesUntil,
      updatesExpired: daysLeft < 0,
      updatesDaysLeft: daysLeft,
      maxDevices: p.maxDevices,
      name: p.name,
      message:
        daysLeft < 0
          ? 'Masa update sudah habis. Aplikasi tetap bisa dipakai; perpanjang untuk mendapat versi baru dan support.'
          : daysLeft <= 30
            ? `Masa update tinggal ${daysLeft} hari.`
            : undefined
    }
  } catch (err) {
    return { ...free, message: err instanceof Error ? err.message : 'Lisensi tidak valid.' }
  }
}

export function maskCode(code: string): string {
  if (code.length <= 8) return code
  return `${code.slice(0, 4)}-••••-••••-${code.slice(-4)}`
}

export function currentPlan(): Plan {
  return getLicenseState().plan
}

export function currentLimits(): FreeLimits {
  if (currentPlan() === 'gratis') return FREE_LIMITS
  return { videoPerBatch: FAIR_USE_LIMIT, clipsPerVideo: FAIR_USE_LIMIT, skuPerProject: FAIR_USE_LIMIT }
}

/** Simpan token offline (diterbitkan admin untuk ID perangkat ini). */
export function installToken(token: string): LicenseState {
  const p = verifyToken(token)
  if (p.deviceId !== getDeviceId()) throw new UserError(`Token ini dibuat untuk perangkat ${p.deviceId}, bukan PC ini (${getDeviceId()}).`)
  kvSet('license', { token: token.trim() })
  return getLicenseState()
}

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20_000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    })
    const text = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      throw new UserError(`Server lisensi memberi jawaban tidak valid (HTTP ${res.status}).`)
    }
    return data
  } catch (err) {
    if (err instanceof UserError) throw err
    throw new UserError('Tidak bisa terhubung ke server lisensi. Periksa internet lalu coba lagi.')
  } finally {
    clearTimeout(timer)
  }
}

function endpoint(base: string, name: string): string {
  if (!base) throw new UserError('Alamat server lisensi belum diatur. Isi di Pengaturan, atau gunakan token offline dari admin.')
  return `${base.replace(/\/+$/, '')}/${name}.php`
}

/** Aktivasi online: hanya mengirim kode lisensi, ID perangkat, nama komputer, dan versi aplikasi. */
export async function activateOnline(serverUrl: string, code: string, appVersion: string, transfer = false): Promise<LicenseState> {
  const clean = code.trim().toUpperCase()
  if (!/^[A-Z0-9-]{8,40}$/.test(clean)) throw new UserError('Kode lisensi tidak valid. Periksa kembali huruf dan angkanya.')
  const data = await postJson(endpoint(serverUrl, 'activate'), {
    code: clean,
    deviceId: getDeviceId(),
    deviceName: os.hostname().slice(0, 40),
    appVersion,
    transfer
  })
  if (!data.ok || typeof data.token !== 'string') {
    throw new UserError(typeof data.error === 'string' ? data.error : 'Aktivasi ditolak server.')
  }
  return installToken(data.token)
}

/** Lepas lisensi dari PC ini agar bisa dipakai di PC lain. */
export async function deactivate(serverUrl: string): Promise<LicenseState> {
  const stored = kvGet<StoredLicense | null>('license', null)
  if (stored?.token && serverUrl) {
    try {
      const p = verifyToken(stored.token)
      const data = await postJson(endpoint(serverUrl, 'deactivate'), { code: p.code, deviceId: getDeviceId() })
      if (!data.ok) throw new UserError(typeof data.error === 'string' ? data.error : 'Server menolak pelepasan lisensi.')
    } catch (err) {
      throw err instanceof UserError ? err : new UserError('Gagal melepas lisensi di server.')
    }
  }
  kvDelete('license')
  return getLicenseState()
}

export function removeLocalLicense(): LicenseState {
  kvDelete('license')
  return getLicenseState()
}

/** Periksa batas paket gratis sebelum proses. Melempar UserError dengan pesan jelas. */
export function assertWithinLimit(kind: keyof FreeLimits, count: number): void {
  const limits = currentLimits()
  const max = limits[kind]
  if (count <= max) return
  const label = kind === 'videoPerBatch' ? `${max} video per batch` : kind === 'clipsPerVideo' ? `${max} klip per video` : `${max} SKU per proyek`
  if (currentPlan() === 'gratis') throw new UserError(`Paket Gratis dibatasi ${label}. Kurangi jumlahnya atau aktifkan lisensi Pro/Studio.`)
  throw new UserError(`Jumlah melebihi batas pemakaian wajar (${label}). Bagi menjadi beberapa batch.`)
}
