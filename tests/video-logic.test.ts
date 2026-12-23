import { describe, expect, it } from 'vitest'
import { getPreset } from '@shared/constants'
import { DEFAULT_HOOK_STYLE } from '@shared/ass'
import { matchByFileName } from '@shared/filename'
import {
  buildBaseChain,
  buildCaption,
  buildFilterGraph,
  clampYPercent,
  computeTiming,
  formatCommission,
  formatPrice,
  layoutText,
  logoPlacement,
  mapSegments,
  maxCharsPerLine,
  outputBaseName,
  pickHook,
  productKeys,
  rowsToProducts,
  templateVars,
  thumbnailTime,
  wrapText
} from '../src/main/modules/video/logic'
import { defaultVideoSettings, mergeVideoSettings } from '../src/main/modules/video/types'

const tiktok = getPreset('tiktok')

describe('video logic: produk', () => {
  it('memetakan baris sheet ke produk dan melewati baris tanpa nama', () => {
    const rows = [
      { 'Nama Produk': 'Serum Vitamin C', Harga: '89000', Komisi: '10', Link: 'https://x.y/a', Toko: 'Glow', Kode: 'SRM-01' },
      { 'Nama Produk': '', Harga: '1', Komisi: '', Link: '', Toko: '', Kode: '' },
      { 'Nama Produk': 'Botol Minum', Harga: 'Rp45.000', Komisi: '5%', Link: '', Toko: 'Rumah', Kode: '' }
    ]
    const products = rowsToProducts(rows, { nama: 'Nama Produk', harga: 'Harga', komisi: 'Komisi', link: 'Link', toko: 'Toko', sku: 'Kode' })
    expect(products).toHaveLength(2)
    expect(products[0]).toMatchObject({ id: 'sku:SRM-01', nama: 'Serum Vitamin C', sku: 'SRM-01' })
    expect(products[1].id).toBe('baris:3')
  })

  it('mencocokkan nama file video ke produk lewat SKU/nama', () => {
    const products = rowsToProducts(
      [
        { n: 'Serum Vitamin C', s: 'SRM-01' },
        { n: 'Botol Minum Lipat', s: 'BTL-22' }
      ],
      { nama: 'n', harga: '', komisi: '', link: '', toko: '', sku: 's' }
    )
    const keys = products.map((p) => ({ keys: productKeys(p) }))
    expect(matchByFileName('BTL-22 review.mp4', keys)).toBe(1)
    expect(matchByFileName('video_serum_vitamin_c_final.mov', keys)).toBe(0)
    expect(matchByFileName('acak.mp4', keys)).toBe(-1)
  })

  it('memformat harga dan komisi', () => {
    expect(formatPrice('89000')).toBe('Rp89.000')
    expect(formatPrice('Rp 45.000')).toBe('Rp 45.000')
    expect(formatPrice('mulai 10rb')).toBe('mulai 10rb')
    expect(formatCommission('10')).toBe('10%')
    expect(formatCommission('7.5')).toBe('7,5%')
    expect(formatCommission('Rp5.000')).toBe('Rp5.000')
  })
})

describe('video logic: hook & caption', () => {
  const product = { id: 'a', nama: 'Serum C', harga: '89000', komisi: '10', link: 'https://l.k/x', toko: 'Glow', sku: 'S1' }
  const vars = templateVars(product, tiktok, { akun: '@glow' })

  it('merotasi hook per nomor video dan mengisi variabel', () => {
    const tpl = 'Hook A {nama_produk}\nHook B {harga}\n\nHook C'
    expect(pickHook(tpl, 1, vars)).toBe('Hook A Serum C')
    expect(pickHook(tpl, 2, vars)).toBe('Hook B Rp89.000')
    expect(pickHook(tpl, 3, vars)).toBe('Hook C')
    expect(pickHook(tpl, 4, vars)).toBe('Hook A Serum C')
    expect(pickHook('', 1, vars)).toBe('')
  })

  it('membuat caption dengan hashtag preset dan disclosure otomatis', () => {
    const s = defaultVideoSettings().caption
    const cap = buildCaption({ ...s, template: '{nama_produk} {harga}', hashtagTemplate: '#racun #rekomendasi', autoDisclosure: true }, tiktok, vars)
    expect(cap.text).toContain('Serum C Rp89.000')
    expect(cap.text).toContain('#tiktokshop')
    expect(cap.hadDisclosure).toBe(true) // #affiliate dari hashtag preset TikTok
    const shorts = getPreset('square')
    const cap2 = buildCaption({ ...s, template: 'Cek {nama_produk}', hashtagTemplate: '', includePresetHashtags: false, autoDisclosure: true, disclosureText: 'Mengandung link affiliate.' }, shorts, vars)
    expect(cap2.hadDisclosure).toBe(false)
    expect(cap2.disclosureAdded).toBe(true)
    expect(cap2.text.endsWith('Mengandung link affiliate.')).toBe(true)
    const cap3 = buildCaption({ ...s, template: 'Cek {nama_produk}', hashtagTemplate: '', includePresetHashtags: false, autoDisclosure: false }, shorts, vars)
    expect(cap3.hasDisclosure).toBe(false)
  })

  it('mencatat variabel kosong dan batas karakter', () => {
    const s = defaultVideoSettings().caption
    const cap = buildCaption({ ...s, template: 'x'.repeat(200) + ' {nama_produk}' }, getPreset('shopee'), templateVars(undefined, getPreset('shopee')))
    expect(cap.missing).toContain('nama_produk')
    expect(cap.overLimit).toBe(true)
  })

  it('tidak menggandakan hashtag yang sudah ada di caption', () => {
    const s = defaultVideoSettings().caption
    const cap = buildCaption({ ...s, template: 'Beli sekarang #affiliate', hashtagTemplate: '#affiliate #racun' }, tiktok, vars)
    expect(cap.text.match(/#affiliate/g)?.length).toBe(1)
  })
})

describe('video logic: tata letak area aman', () => {
  it('membungkus teks sesuai lebar', () => {
    expect(wrapText('satu dua tiga empat lima', 9)).toBe('satu dua\ntiga\nempat\nlima')
    expect(wrapText('abcdefghijkl', 5)).toBe('abcde\nfghij\nkl')
  })

  it('menjaga hook di dalam area aman atas/bawah', () => {
    const style = { ...DEFAULT_HOOK_STYLE, yPercent: 2 }
    const y = clampYPercent(style, 2, 1080, 1920, tiktok.safe)
    expect(y).toBeGreaterThan(tiktok.safe.top * 100)
    const yBottom = clampYPercent({ ...style, yPercent: 99 }, 3, 1080, 1920, tiktok.safe)
    expect(yBottom).toBeLessThan((1 - tiktok.safe.bottom) * 100)
    const l = layoutText('Jangan beli serum vitamin C ini sebelum nonton sampai habis ya!', DEFAULT_HOOK_STYLE, 1080, 1920, tiktok.safe)
    const maxChars = maxCharsPerLine(DEFAULT_HOOK_STYLE, 1080, tiktok.safe)
    expect(l.lines).toBeGreaterThan(1)
    for (const line of l.text.split('\n')) expect(line.length).toBeLessThanOrEqual(maxChars)
    // lebar perkiraan per baris tidak melewati area aman kanan (15%)
    expect(maxChars * DEFAULT_HOOK_STYLE.fontSize * 0.6).toBeLessThan(1080 * 0.7)
  })

  it('menaruh logo di dalam area aman', () => {
    const p = logoPlacement('kanan-atas', tiktok, 200, 80)
    expect(p.x + 200).toBeLessThanOrEqual(1080 * (1 - tiktok.safe.right))
    expect(p.y).toBeGreaterThanOrEqual(1920 * tiktok.safe.top)
    const q = logoPlacement('kiri-bawah', tiktok, 200, 80)
    expect(q.y + 80).toBeLessThanOrEqual(1920 * (1 - tiktok.safe.bottom))
    expect(q.x).toBeGreaterThanOrEqual(1080 * tiktok.safe.left)
  })
})

describe('video logic: waktu & nama file', () => {
  it('menghitung potong awal/akhir dan kecepatan', () => {
    const t = computeTiming(10, { trimStart: 1, trimEnd: 1, speed: 1.1 })
    expect(t.start).toBe(1)
    expect(t.sourceDuration).toBe(8)
    expect(t.outputDuration).toBeCloseTo(7.273, 2)
    expect(() => computeTiming(2, { trimStart: 1, trimEnd: 0.8, speed: 1 })).toThrow(/terlalu pendek/)
    const p = computeTiming(30, { trimStart: 0, trimEnd: 0, speed: 1.25 }, 5)
    expect(p.outputDuration).toBe(5)
    expect(p.sourceDuration).toBe(6.25)
  })

  it('memetakan subtitle ke waktu hasil', () => {
    const t = computeTiming(10, { trimStart: 2, trimEnd: 0, speed: 2 })
    const segs = mapSegments(
      [
        { id: 'a', start: 0, end: 1.5, text: 'terpotong' },
        { id: 'b', start: 3, end: 5, text: 'masuk' },
        { id: 'c', start: 9, end: 12, text: 'akhir' }
      ],
      t
    )
    expect(segs.map((s) => s.text)).toEqual(['masuk', 'akhir'])
    expect(segs[0]).toMatchObject({ start: 0.5, end: 1.5 })
    expect(segs[1].end).toBe(4)
  })

  it('memilih waktu thumbnail', () => {
    expect(thumbnailTime('tanpa', 0, 10)).toBeNull()
    expect(thumbnailTime('awal', 0, 10)).toBe(0.3)
    expect(thumbnailTime('tengah', 0, 10)).toBe(5)
    expect(thumbnailTime('akhir', 0, 10)).toBe(9.75)
    expect(thumbnailTime('detik', 99, 10)).toBe(9.75)
  })

  it('membuat nama file dari pola', () => {
    const name = outputBaseName('{tanggal}_{produk}_{platform}_{nomor}', {
      dateStamp: '20261223',
      product: { id: 'x', nama: 'Serum Vitamin C', harga: '', komisi: '', link: '', toko: '', sku: '' },
      preset: tiktok,
      index: 7,
      sourcePath: 'C:\\video\\asli.mp4'
    })
    expect(name).toBe('20261223_serum-vitamin-c_tiktok_007')
    expect(outputBaseName('{nama_asli}', { dateStamp: 'x', preset: tiktok, index: 1, sourcePath: '/a/b/klip 1.mov' })).toBe('klip 1')
  })
})

describe('video logic: filter graph', () => {
  it('membangun rantai crop tengah, manual, dan blur', () => {
    expect(buildBaseChain(1080, 1920, { mode: 'tengah', offsetX: 10, offsetY: 90 })).toContain('x=(iw-ow)*0.5:y=(ih-oh)*0.5')
    expect(buildBaseChain(1080, 1920, { mode: 'manual', offsetX: 10, offsetY: 90 })).toContain('x=(iw-ow)*0.1:y=(ih-oh)*0.9')
    const blur = buildBaseChain(1080, 1920, { mode: 'blur', offsetX: 50, offsetY: 50, blurStrength: 50 })
    expect(blur).toContain('boxblur')
    expect(blur).toContain('overlay=x=(W-w)/2:y=(H-h)/2')
  })

  it('menyusun graph lengkap dengan logo, ASS, kecepatan, dan audio', () => {
    const g = buildFilterGraph({
      width: 1080,
      height: 1920,
      crop: { mode: 'tengah', offsetX: 50, offsetY: 50, blurStrength: 40 },
      speed: 1.1,
      sourceFps: 30,
      hasAudio: true,
      loudnorm: true,
      assFile: 'overlay.ass',
      fontsDir: 'fonts',
      logo: { inputIndex: 1, width: 200, opacity: 0.8, x: 10, y: 20 }
    })
    expect(g.filter).toContain('setpts=(PTS-STARTPTS)/1.1')
    expect(g.filter).toContain('[1:v]scale=w=200')
    expect(g.filter).toContain('subtitles=overlay.ass:fontsdir=fonts')
    expect(g.filter).toContain('atempo=1.1')
    expect(g.filter).toContain('loudnorm')
    expect(g.audioMap).toBe('[aout]')
    const silent = buildFilterGraph({ width: 1080, height: 1080, crop: { mode: 'blur', offsetX: 50, offsetY: 50, blurStrength: 40 }, speed: 1, sourceFps: 120, hasAudio: false, loudnorm: true, silentAudioIndex: 2 })
    expect(silent.audioMap).toBe('2:a')
    expect(silent.filter).toContain('fps=60')
    expect(silent.filter).not.toContain('[0:a]')
  })

  it('menggabungkan pengaturan tersimpan lama dengan bawaan', () => {
    const m = mergeVideoSettings({ presets: ['shopee'], hook: { enabled: false } })
    expect(m.presets).toEqual(['shopee'])
    expect(m.hook.enabled).toBe(false)
    expect(m.hook.style.fontSize).toBeGreaterThan(0)
    expect(m.caption.disclosureText.length).toBeGreaterThan(10)
  })
})
