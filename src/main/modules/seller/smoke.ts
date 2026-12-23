// Smoke test modul seller tanpa UI dan tanpa electron: membuktikan sharp (termasuk teks dengan font bawaan) dan SheetJS berjalan.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { calculateMargin } from '@shared/margin'
import { readSheet, writeSheet } from '../../core/sheet'
import { guessMapping, importCatalogFile } from './catalog'
import { exportCatalog } from './export'
import { BUILTIN_EXPORT_TEMPLATES, DEFAULT_COSTS, DEFAULT_PHOTO, type PhotoOptions } from './model'
import { makeSampleLogo, processSkuPhotos } from './photo'
import { payloadFor } from './batch'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Smoke seller gagal: ${msg}`)
}

export async function smokeSeller(workDir: string): Promise<string> {
  const dir = path.join(workDir, 'seller-smoke')
  fs.rmSync(dir, { recursive: true, force: true })
  const photoDir = path.join(dir, 'foto')
  fs.mkdirSync(photoDir, { recursive: true })

  // 1) Dua foto uji: landscape dan portrait.
  const mk = async (file: string, w: number, h: number, color: string) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 3}" fill="#FFFFFF"/></svg>`
    await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(path.join(photoDir, file))
  }
  await mk('landscape.jpg', 1600, 900, '#2563EB')
  await mk('portrait.jpg', 800, 1400, '#16A34A')
  const logo = await makeSampleLogo(path.join(dir, 'logo.png'), 'CT')

  // 2) Katalog kecil → xlsx → baca lagi.
  const catalog = writeSheet(
    path.join(dir, 'katalog.xlsx'),
    ['SKU', 'Nama Produk', 'Kategori', 'Modal', 'Harga Jual', 'Stok', 'Berat', 'Foto', 'Varian', 'Diskon'],
    [{ SKU: 'UJI-001', 'Nama Produk': 'Produk Uji', Kategori: 'Uji', Modal: 30000, 'Harga Jual': 60000, Stok: 10, Berat: 200, Foto: 'landscape.jpg; portrait.jpg', Varian: 'Merah', Diskon: 20 }]
  )
  const sheet = readSheet(catalog)
  assert(sheet.rows.length === 1 && sheet.rows[0].SKU === 'UJI-001', 'katalog xlsx tidak terbaca ulang')
  const mapping = guessMapping(sheet.headers)
  assert(mapping.sku === 'SKU' && mapping.hargaJual === 'Harga Jual' && mapping.foto === 'Foto', 'tebakan kolom salah')
  const imp = importCatalogFile(catalog, mapping, { photoDir })
  const product = imp.products[0]
  assert(product.foto.length === 2 && product.fotoMissing.length === 0, 'foto katalog tidak ditemukan')

  // 3) Proses foto: latar blur + frame promo + badge -20% + watermark logo + rename SKU.
  const opts: PhotoOptions = {
    ...structuredClone(DEFAULT_PHOTO),
    preset: '1024',
    fit: 'blur',
    frame: { ...DEFAULT_PHOTO.frame, enabled: true, label: '12.12 SALE' },
    badge: { ...DEFAULT_PHOTO.badge, enabled: true, source: 'tetap', value: 20 },
    watermark: { ...DEFAULT_PHOTO.watermark, enabled: true, mode: 'logo', logoPath: logo, position: 'kiri-atas', opacity: 0.8 },
    format: 'jpg',
    rename: true
  }
  const outDir = path.join(dir, 'hasil')
  const res = await processSkuPhotos(payloadFor(product), opts, outDir)
  assert(res.failures.length === 0, `foto gagal: ${res.failures.map((f) => f.error).join('; ')}`)
  const names = res.outputs.map((o) => path.basename(o))
  assert(names[0] === 'UJI-001.jpg' && names[1] === 'UJI-001-2.jpg', `nama hasil salah: ${names.join(', ')}`)
  for (const o of res.outputs) {
    const m = await sharp(o).metadata()
    assert(m.format === 'jpeg' && m.width === 1024 && m.height === 1024, `${path.basename(o)} bukan JPEG 1024×1024`)
  }

  // 4) Margin & ekspor.
  const margin = calculateMargin({ modal: 30000, hargaJual: 60000, diskonPersen: 20, biayaPlatformPersen: 8, subsidiOngkir: 0, biayaKemasan: 1000, biayaLain: 0, marginMinPersen: 15 })
  assert(margin.hargaCampaign === 48000 && margin.marginRp === 13160, `hitungan margin salah (${margin.marginRp})`)
  const products = [{ ...product, hasilFoto: res.outputs }]
  const template = BUILTIN_EXPORT_TEMPLATES[0]
  const xlsx = exportCatalog({ products, costs: DEFAULT_COSTS }, template, path.join(dir, 'ekspor', 'katalog-olahan.xlsx'))
  const csv = exportCatalog({ products, costs: DEFAULT_COSTS }, template, path.join(dir, 'ekspor', 'katalog-olahan.csv'))
  assert(fs.existsSync(xlsx) && fs.statSync(xlsx).size > 0, 'file ekspor xlsx tidak dibuat')
  assert(fs.existsSync(csv) && fs.readFileSync(csv, 'utf8').includes('UJI-001'), 'file ekspor csv tidak dibuat')
  const back = readSheet(xlsx)
  assert(back.rows[0]?.SKU === 'UJI-001', 'ekspor xlsx tidak terbaca ulang')

  return `Seller OK: 2 foto diproses ke JPEG 1024×1024 (latar blur, frame promo, badge -20%, watermark logo, nama SKU), margin Rp${margin.marginRp.toLocaleString('id-ID')}, ekspor XLSX & CSV berhasil.`
}
