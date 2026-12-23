import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { renderTemplate, parseNumber, formatRupiah, normalizeHashtags, hasDisclosure } from '@shared/template'
import { parseSrt, toSrt, splitSegment, mergeSegments, buildTimeMap } from '@shared/subtitle'
import { assColor, buildOverlayAss, DEFAULT_SUB_STYLE } from '@shared/ass'
import { applyRenamePattern, sanitizeFileName, matchByFileName } from '@shared/filename'
import { calculateMargin } from '@shared/margin'
import { friendlyError, UserError } from '@shared/errors'
import { DISCLOSURE_KEYWORDS } from '@shared/constants'
import { initRuntime } from '../src/main/core/runtime'
import { openDb } from '../src/main/core/db'
import { seedBuiltinTemplates, listTemplates, saveTemplate, exportTemplates, importTemplates, deleteTemplate } from '../src/main/core/templates'
import { verifyToken, getDeviceId, installToken, getLicenseState, assertWithinLimit, removeLocalLicense } from '../src/main/core/license'
import { registerRunner, createJob, waitForJob, retryFailed, jobStats, jobLogText } from '../src/main/core/jobs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-core-'))

beforeAll(async () => {
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: tmp, isPackaged: false, appVersion: '0.0.0' })
  await openDb(path.join(tmp, 'data.sqlite'))
  seedBuiltinTemplates()
})

describe('template', () => {
  it('mengisi variabel dan cadangan', () => {
    const r = renderTemplate('{nama_produk} cuma {harga}! {link|cek keranjang} {toko}', { nama_produk: 'Serum', harga: 'Rp89.000' })
    expect(r.text).toBe('Serum cuma Rp89.000! cek keranjang')
    expect(r.missing).toEqual(['toko'])
  })
  it('membaca angka format Indonesia', () => {
    expect(parseNumber('Rp89.000')).toBe(89000)
    expect(parseNumber('1.250,75')).toBe(1250.75)
    expect(parseNumber('10%')).toBe(10)
    expect(parseNumber('12,5')).toBe(12.5)
    expect(parseNumber('1,250,000')).toBe(1250000)
    expect(formatRupiah(1250000)).toBe('Rp1.250.000')
  })
  it('hashtag & disclosure', () => {
    expect(normalizeHashtags('affiliate, #Racun #racun fyp!')).toEqual(['#affiliate', '#Racun', '#fyp'])
    expect(hasDisclosure('Link affiliate di bio', DISCLOSURE_KEYWORDS)).toBe(true)
    expect(hasDisclosure('beli sekarang', DISCLOSURE_KEYWORDS)).toBe(false)
  })
})

describe('subtitle & ass', () => {
  it('SRT bolak-balik', () => {
    const srt = '1\n00:00:01,000 --> 00:00:02,500\nHalo <i>semua</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nBaris dua\n'
    const segs = parseSrt(srt)
    expect(segs).toHaveLength(2)
    expect(segs[0].text).toBe('Halo semua')
    expect(parseSrt(toSrt(segs))[1].start).toBe(3)
  })
  it('pisah dan gabung segmen', () => {
    const seg = { id: 'a', start: 0, end: 4, text: 'satu dua tiga empat' }
    const [l, r] = splitSegment(seg, 2, 'b')!
    expect(l.text).toBe('satu dua')
    expect(r.text).toBe('tiga empat')
    expect(mergeSegments(l, r).text).toBe('satu dua tiga empat')
  })
  it('pemetaan waktu saat jeda dibuang', () => {
    const map = buildTimeMap([{ start: 0, end: 2 }, { start: 5, end: 7 }])
    expect(map(1)).toBe(1)
    expect(map(6)).toBe(3)
    expect(map(3)).toBeNull()
  })
  it('warna ASS dan mode kata', () => {
    expect(assColor('#FF8000')).toBe('&H000080FF')
    const ass = buildOverlayAss({ width: 1080, height: 1920, duration: 3, overlays: [{ text: 'Hook {x}', style: DEFAULT_SUB_STYLE }], subtitle: { mode: 'kata', style: DEFAULT_SUB_STYLE, words: [{ text: 'halo', start: 0, end: 0.5 }, { text: 'dunia', start: 0.5, end: 1 }] } })
    expect(ass).toContain('PlayResY: 1920')
    expect(ass).toContain('Hook (x)')
    expect(ass.match(/Dialogue: .*Subtitle/g)).toHaveLength(2)
  })
})

describe('filename', () => {
  it('pola rename & sanitasi', () => {
    expect(applyRenamePattern('{tanggal}_{produk}_{platform}_{nomor}', { tanggal: '20261223', produk: 'Serum Vit C!', platform: 'TikTok', nomor: 7 })).toBe('20261223_serum-vit-c_tiktok_007')
    expect(sanitizeFileName('a<b>:c?.')).toBe('abc')
    expect(sanitizeFileName('CON')).toBe('CON_')
  })
  it('cocokkan nama file ke produk', () => {
    const products = [{ keys: ['SRM-001', 'Serum Vitamin C'] }, { keys: ['TMB-02', 'Tumbler Stainless'] }]
    expect(matchByFileName('video_tmb-02_review.mp4', products)).toBe(1)
    expect(matchByFileName('serum vitamin c unboxing.mov', products)).toBe(0)
    expect(matchByFileName('lain.mp4', products)).toBe(-1)
  })
})

describe('margin', () => {
  it('menghitung margin, status dan harga minimum', () => {
    const r = calculateMargin({ modal: 50000, hargaJual: 100000, diskonPersen: 20, biayaPlatformPersen: 10, subsidiOngkir: 5000, biayaKemasan: 2000, biayaLain: 0, marginMinPersen: 15 })
    expect(r.hargaCampaign).toBe(80000)
    expect(r.biayaPlatform).toBe(8000)
    expect(r.marginRp).toBe(15000)
    expect(r.status).toBe('aman')
    expect(r.hargaMinimum).toBe(76000)
    const rugi = calculateMargin({ modal: 90000, hargaJual: 100000, diskonPersen: 30, biayaPlatformPersen: 10, subsidiOngkir: 0, biayaKemasan: 0, biayaLain: 0, marginMinPersen: 10 })
    expect(rugi.status).toBe('negatif')
  })
})

describe('errors', () => {
  it('pesan Bahasa Indonesia', () => {
    expect(friendlyError(new Error('ENOSPC: no space left on device'))).toMatch(/Ruang penyimpanan penuh/)
    expect(friendlyError(new Error('moov atom not found'))).toMatch(/Video rusak/)
    expect(friendlyError(new UserError('Pesan khusus.'))).toBe('Pesan khusus.')
  })
})

describe('template store', () => {
  it('bawaan, simpan, ekspor, impor', () => {
    expect(listTemplates('hook').some((t) => t.builtin)).toBe(true)
    const t = saveTemplate({ type: 'caption', name: 'Caption saya', content: '{nama_produk} mantap' })
    expect(() => saveTemplate({ id: 'builtin:hook-umum', type: 'hook', name: 'x', content: 'y' })).toThrow(/bawaan/)
    const exp = exportTemplates(true)
    deleteTemplate(t.id)
    expect(importTemplates(exp)).toBe(1)
    expect(() => importTemplates({ foo: 1 })).toThrow(/tidak valid/)
  })
})

describe('lisensi', () => {
  it('token sah dipasang, token palsu ditolak, batas gratis berlaku', () => {
    // Pasangan kunci sementara khusus tes.
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
    const seedFile = path.join(tmp, 'seed.b64')
    fs.writeFileSync(seedFile, privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(16).toString('base64'))
    process.env.CCT_LICENSE_PRIVATE_KEY_FILE = seedFile
    process.env.CCT_LICENSE_PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64')
    expect(getLicenseState().plan).toBe('gratis')
    expect(() => assertWithinLimit('videoPerBatch', 6)).toThrow(/Paket Gratis/)
    const token = execFileSync('node', ['tools/license-keygen.mjs', 'issue', '--plan', 'pro', '--device', getDeviceId(), '--name', 'Uji'], { encoding: 'utf8' }).trim()
    expect(verifyToken(token).plan).toBe('pro')
    const st = installToken(token)
    expect(st.plan).toBe('pro')
    expect(st.updatesExpired).toBe(false)
    expect(() => assertWithinLimit('videoPerBatch', 6)).not.toThrow()
    const [body, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), plan: 'studio' })).toString('base64url')
    expect(() => verifyToken(`${forged}.${sig}`)).toThrow(/Tanda tangan/)
    const other = execFileSync('node', ['tools/license-keygen.mjs', 'issue', '--plan', 'pro', '--device', 'AAAA-BBBB-CCCC-DDDD'], { encoding: 'utf8' }).trim()
    expect(() => installToken(other)).toThrow(/perangkat/)
    removeLocalLicense()
    expect(getLicenseState().plan).toBe('gratis')
  })
})

describe('antrean', () => {
  it('error satu item tidak menghentikan item lain, ulangi yang gagal', async () => {
    let fail = true
    registerRunner('seller', {
      runItem: async ({ item, progress }) => {
        progress(0.5)
        if ((item.payload as { bad?: boolean }).bad && fail) throw new Error('ENOENT: no such file')
        return [`/hasil/${item.label}`]
      },
      concurrency: () => 2
    })
    const job = createJob({ module: 'seller', name: 'Uji', outputDir: path.join(tmp, 'out'), options: {}, items: [{ label: 'a', payload: {} }, { label: 'b', payload: { bad: true } }, { label: 'c', payload: {} }] })
    const done = await waitForJob(job.id)
    expect(done.items.map((i) => i.status)).toEqual(['berhasil', 'gagal', 'berhasil'])
    expect(done.items[1].error).toMatch(/tidak ditemukan/)
    expect(jobLogText(job.id)).toContain('GAGAL')
    fail = false
    const again = retryFailed(job.id)
    const done2 = await waitForJob(again.id)
    expect(done2.items).toHaveLength(1)
    expect(done2.items[0].status).toBe('berhasil')
    expect(jobStats().skus).toBe(3)
  })
})
