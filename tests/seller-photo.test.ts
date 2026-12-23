import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { initRuntime } from '../src/main/core/runtime'
import { DEFAULT_PHOTO, type PhotoOptions } from '../src/main/modules/seller/model'
import { discountLabel, makeSampleLogo, outputNameFor, processPhoto, processSkuPhotos, renderText, safeColor } from '../src/main/modules/seller/photo'

let dir = ''
let landscape = ''
let portrait = ''
let pngAlpha = ''
let logo = ''

async function solid(file: string, w: number, h: number, color: string): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/><rect x="${w * 0.4}" y="${h * 0.4}" width="${w * 0.2}" height="${h * 0.2}" fill="#000"/></svg>`
  await sharp(Buffer.from(svg)).jpeg().toFile(file)
  return file
}

/** Rata-rata warna pada titik (x,y) */
async function pixel(file: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

function opts(over: Partial<PhotoOptions> = {}): PhotoOptions {
  return { ...structuredClone(DEFAULT_PHOTO), ...over }
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-seller-photo-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: dir, isPackaged: false, appVersion: '0.0.0' })
  landscape = await solid(path.join(dir, 'landscape.jpg'), 1600, 800, '#2563EB')
  portrait = await solid(path.join(dir, 'portrait.jpg'), 600, 1200, '#16A34A')
  pngAlpha = path.join(dir, 'alpha.png')
  await sharp({ create: { width: 500, height: 300, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).png().toFile(pngAlpha)
  logo = await makeSampleLogo(path.join(dir, 'logo.png'), 'GS')
})

describe('pipeline foto sharp', () => {
  it('mode latar putih: foto landscape diberi latar putih di atas & bawah', async () => {
    const out = path.join(dir, 'out', 'putih.jpg')
    const r = await processPhoto(landscape, out, opts({ fit: 'putih' }))
    const m = await sharp(out).metadata()
    expect([m.width, m.height, m.format]).toEqual([1024, 1024, 'jpeg'])
    expect(r.bytes).toBeGreaterThan(0)
    const top = await pixel(out, 512, 20)
    expect(Math.min(...top)).toBeGreaterThan(240)
    const mid = await pixel(out, 100, 512)
    expect(mid[2]).toBeGreaterThan(200) // biru
  })

  it('mode crop tengah: seluruh kanvas terisi foto (tanpa latar putih)', async () => {
    const out = path.join(dir, 'out', 'crop.jpg')
    await processPhoto(portrait, out, opts({ fit: 'crop', preset: '800' }))
    const m = await sharp(out).metadata()
    expect([m.width, m.height]).toEqual([800, 800])
    const corner = await pixel(out, 5, 5)
    expect(corner[1]).toBeGreaterThan(100)
    expect(corner[0]).toBeLessThan(80) // hijau, bukan putih
  })

  it('mode latar blur: area kosong diisi versi blur foto, ukuran custom', async () => {
    const out = path.join(dir, 'out', 'blur.jpg')
    await processPhoto(portrait, out, opts({ fit: 'blur', preset: 'custom', width: 1200, height: 900 }))
    const m = await sharp(out).metadata()
    expect([m.width, m.height]).toEqual([1200, 900])
    const side = await pixel(out, 30, 450)
    expect(side[1]).toBeGreaterThan(side[0]) // kehijauan dari latar blur
    expect(Math.min(...side)).toBeLessThan(240)
  })

  it('PNG transparan diratakan ke putih dan bisa jadi WEBP', async () => {
    const out = path.join(dir, 'out', 'alpha.webp')
    await processPhoto(pngAlpha, out, opts({ fit: 'crop', format: 'webp', quality: 70 }))
    const m = await sharp(out).metadata()
    expect(m.format).toBe('webp')
    const p = await pixel(out, 500, 500)
    expect(Math.min(...p)).toBeGreaterThan(240)
  })

  it('frame promo + badge diskon + watermark logo & teks', async () => {
    const out = path.join(dir, 'out', 'promo.jpg')
    const o = opts({
      fit: 'putih',
      frame: { ...DEFAULT_PHOTO.frame, enabled: true, color: '#E11D48', label: '12.12 SALE', position: 'bawah' },
      badge: { ...DEFAULT_PHOTO.badge, enabled: true, source: 'sku', position: 'kanan-atas', color: '#F59E0B' },
      watermark: { ...DEFAULT_PHOTO.watermark, enabled: true, mode: 'logo', logoPath: logo, position: 'kiri-atas', opacity: 0.9, sizePct: 15 }
    })
    await processPhoto(landscape, out, o, { discount: 20 })
    // Frame merah di tepi kiri.
    const edge = await pixel(out, 3, 300)
    expect(edge[0]).toBeGreaterThan(180)
    expect(edge[1]).toBeLessThan(80)
    // Banner label bawah berwarna frame (di luar teks).
    const banner = await pixel(out, 40, 1000)
    expect(banner[0]).toBeGreaterThan(180)
    // Badge oranye di kanan atas.
    const badge = await pixel(out, 1024 - 26 - 30 - 112, 26 + 30 + 30) // dalam lingkaran, di atas teks
    expect(badge[0]).toBeGreaterThan(200)
    expect(badge[2]).toBeLessThan(80)
    // Logo ungu di kiri atas.
    const lg = await pixel(out, 26 + 30 + 77, 26 + 30 + 15)
    expect(lg[2]).toBeGreaterThan(lg[1])
    fs.copyFileSync(out, path.join(os.tmpdir(), 'cct-seller-promo-preview.jpg'))

    const out2 = path.join(dir, 'out', 'teks.jpg')
    await processPhoto(portrait, out2, opts({ fit: 'blur', badge: { ...DEFAULT_PHOTO.badge, enabled: true, source: 'tetap', value: 35, shape: 'kotak', position: 'kiri-bawah' }, watermark: { ...DEFAULT_PHOTO.watermark, enabled: true, mode: 'teks', text: 'Glow Store', position: 'tengah', opacity: 0.7 } }))
    fs.copyFileSync(out2, path.join(os.tmpdir(), 'cct-seller-teks-preview.jpg'))
    expect((await sharp(out2).metadata()).width).toBe(1024)
  })

  it('badge sumber SKU tanpa diskon tidak digambar', async () => {
    const a = path.join(dir, 'out', 'nobadge.jpg')
    const b = path.join(dir, 'out', 'plain.jpg')
    await processPhoto(landscape, a, opts({ badge: { ...DEFAULT_PHOTO.badge, enabled: true, source: 'sku' } }), { discount: null })
    await processPhoto(landscape, b, opts())
    expect(await pixel(a, 900, 100)).toEqual(await pixel(b, 900, 100))
    expect(discountLabel(19.6)).toBe('-20%')
    expect(discountLabel(0)).toBe('')
  })

  it('teks memakai font bawaan dan muat di kotak', async () => {
    const t = await renderText('-20%', { weight: 'black', sizePx: 400, color: '#fff', maxWidth: 200, maxHeight: 100 })
    expect(t.width).toBeLessThanOrEqual(200)
    expect(t.height).toBeLessThanOrEqual(100)
    expect(t.width).toBeGreaterThan(100)
    expect(safeColor('abc', '#000000')).toBe('#AABBCC')
    expect(safeColor('"><script>', '#000000')).toBe('#000000')
  })

  it('per SKU: rename SKU.jpg, SKU-2.jpg; foto gagal tidak menghentikan foto lain', async () => {
    const broken = path.join(dir, 'rusak.jpg')
    fs.writeFileSync(broken, 'bukan gambar')
    const out = path.join(dir, 'sku')
    const r = await processSkuPhotos({ productId: 'p', sku: 'ABC/01', nama: 'x', photos: [landscape, broken, path.join(dir, 'hilang.jpg'), portrait], discount: 10 }, opts({ folderPerSku: true }), out)
    expect(r.outputs.map((o) => path.basename(o))).toEqual(['ABC01.jpg', 'ABC01-4.jpg'])
    expect(path.basename(path.dirname(r.outputs[0]))).toBe('ABC01')
    expect(r.failures).toHaveLength(2)
    expect(r.failures[0].error).toMatch(/rusak|tidak didukung/i)
    expect(r.failures[1].error).toMatch(/tidak ditemukan/)
    expect(outputNameFor({ sku: 'X' }, '/a/Foto Asli.png', 0, opts({ rename: false, format: 'webp' }))).toBe('Foto Asli.webp')
  })

  it('dibatalkan lewat signal', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(processSkuPhotos({ productId: 'p', sku: 'A', nama: 'x', photos: [landscape], discount: null }, opts(), path.join(dir, 'batal'), { signal: ctrl.signal })).rejects.toThrow(/dibatalkan/)
  })
})
