// Impor katalog Excel/CSV, pemetaan kolom, pencarian foto, dan pembuat contoh katalog. Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { IMAGE_EXTENSIONS } from '@shared/constants'
import { UserError } from '@shared/errors'
import { parseNumber } from '@shared/template'
import { guessColumn, listSheetNames, readSheet, writeSheet } from '../../core/sheet'
import { CATALOG_FIELDS, GUESS_ORDER, columnKey, type CatalogField, type ColumnMapping, type Product, type SheetPreview } from './model'
import { makeSampleProductPhoto } from './photo'

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Tebak pemetaan kolom: pencocokan persis dulu untuk semua kolom, lalu pencocokan sebagian (guessColumn). */
export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  const used = new Set<string>()
  const fields = GUESS_ORDER.map((k) => CATALOG_FIELDS.find((f) => f.key === k)!)
  for (const f of fields) {
    for (const c of f.candidates) {
      const h = headers.find((x) => !used.has(x) && norm(x) === norm(c))
      if (h) {
        mapping[f.key] = h
        used.add(h)
        break
      }
    }
  }
  for (const f of fields) {
    if (mapping[f.key]) continue
    const remaining = headers.filter((h) => !used.has(h))
    const h = guessColumn(remaining, f.candidates)
    if (h) {
      mapping[f.key] = h
      used.add(h)
    }
  }
  return mapping
}

export function inspectSheet(filePath: string, sheetName?: string): SheetPreview {
  const data = readSheet(filePath, sheetName)
  if (data.headers.length === 0) throw new UserError('Baris judul kolom tidak ditemukan di file ini.')
  let sheetNames: string[] = [data.sheetName]
  try {
    sheetNames = listSheetNames(filePath)
  } catch {
    /* abaikan */
  }
  return {
    filePath,
    headers: data.headers,
    rows: data.rows.slice(0, 8),
    rowCount: data.rows.length,
    sheetNames,
    sheetName: data.sheetName,
    mapping: guessMapping(data.headers)
  }
}

function toNumber(v: string | undefined, field: CatalogField): number | null {
  if (v === undefined) return null
  const s = String(v).trim()
  if (!s || s === '-') return null
  const n = parseNumber(s)
  if (!Number.isFinite(n)) return null
  if (field === 'diskon') {
    // "0,2" atau 0.2 tanpa tanda % dianggap pecahan (20%).
    if (!s.includes('%') && n > 0 && n < 1) return Math.round(n * 1000) / 10
    return Math.min(100, Math.max(0, n))
  }
  if (field === 'stok') return Math.round(n)
  return n
}

const URL_RE = /^(https?:)?\/\//i
const WIN_ABS = /^[a-zA-Z]:[\\/]|^\\\\/

function isAbsolutePath(p: string): boolean {
  return path.isAbsolute(p) || WIN_ABS.test(p)
}

/** Pisahkan isi kolom foto: beberapa nama/path dipisah ; , | atau baris baru. */
export function splitPhotoCell(raw: string): string[] {
  if (!raw) return []
  const s = raw.trim()
  if (!s) return []
  // Koma hanya dipakai sebagai pemisah bila tidak ada ; atau |, agar nama file berkoma tetap aman bila ada pemisah lain.
  const sep = /[;|\n]/.test(s) ? /[;|\n]+/ : /,+/
  return s
    .split(sep)
    .map((x) => x.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
}

export class DirCache {
  private cache = new Map<string, string[]>()
  list(dir: string): string[] {
    let v = this.cache.get(dir)
    if (!v) {
      try {
        v = fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => e.name)
      } catch {
        v = []
      }
      this.cache.set(dir, v)
    }
    return v
  }
}

function findInDir(dir: string, name: string, cache: DirCache): string | null {
  const files = cache.list(dir)
  const lower = name.toLowerCase()
  const exact = files.find((f) => f.toLowerCase() === lower)
  if (exact) return path.join(dir, exact)
  if (!path.extname(name)) {
    for (const ext of IMAGE_EXTENSIONS) {
      const hit = files.find((f) => f.toLowerCase() === lower + ext)
      if (hit) return path.join(dir, hit)
    }
  }
  return null
}

/**
 * Cari file foto untuk satu produk. Entri bisa path absolut, nama file relatif terhadap folder foto,
 * atau path relatif. Bila kolom foto kosong dan folder foto diisi, foto dicocokkan dengan SKU (SKU.jpg, SKU-2.jpg, SKU_1.jpg…).
 */
export function resolvePhotos(raw: string, sku: string, opts: { photoDir?: string; baseDir?: string; cache?: DirCache }): { foto: string[]; missing: string[] } {
  const cache = opts.cache ?? new DirCache()
  const dirs = [opts.photoDir, opts.baseDir].filter((d): d is string => !!d && fs.existsSync(d))
  const foto: string[] = []
  const missing: string[] = []
  const entries = splitPhotoCell(raw)
  for (const e of entries) {
    if (URL_RE.test(e)) {
      missing.push(`${e} (alamat internet tidak didukung, unduh dulu fotonya ke komputer)`)
      continue
    }
    let found: string | null = null
    if (isAbsolutePath(e)) {
      if (fs.existsSync(e) && fs.statSync(e).isFile()) found = e
      else found = findInDir(path.dirname(e), path.basename(e), cache)
    } else {
      for (const d of dirs) {
        const direct = path.join(d, e)
        if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
          found = direct
          break
        }
        const sub = path.dirname(e) === '.' ? d : path.join(d, path.dirname(e))
        found = findInDir(sub, path.basename(e), cache)
        if (found) break
      }
    }
    if (found && IMAGE_EXTENSIONS.includes(path.extname(found).toLowerCase())) {
      if (!foto.includes(found)) foto.push(found)
    } else if (found) {
      missing.push(`${e} (bukan file foto JPG/PNG/WEBP)`)
    } else {
      missing.push(e)
    }
  }
  if (entries.length === 0 && opts.photoDir && sku.trim()) {
    const key = sku.trim().toLowerCase()
    const files = cache
      .list(opts.photoDir)
      .filter((f) => IMAGE_EXTENSIONS.includes(path.extname(f).toLowerCase()))
      .filter((f) => {
        const n = path.parse(f).name.toLowerCase()
        return n === key || (n.startsWith(key) && /^[-_ ()]/.test(n.slice(key.length)))
      })
      .sort((a, b) => {
        // Foto bernama persis SKU menjadi foto utama, sisanya urut nomor (SKU-2, SKU_3 …).
        const sa = path.parse(a).name.toLowerCase().slice(key.length).replace(/^[-_ (]+/, '')
        const sb = path.parse(b).name.toLowerCase().slice(key.length).replace(/^[-_ (]+/, '')
        if (!sa !== !sb) return sa ? 1 : -1
        return sa.localeCompare(sb, 'id', { numeric: true })
      })
    for (const f of files) foto.push(path.join(opts.photoDir, f))
  }
  return { foto, missing }
}

export function rowToProduct(row: Record<string, string>, mapping: ColumnMapping, extraColumns: { key: string; header: string }[]): Omit<Product, 'foto' | 'fotoMissing'> {
  const g = (f: CatalogField) => {
    const h = mapping[f]
    return h ? (row[h] ?? '').trim() : ''
  }
  const extra: Record<string, string> = {}
  for (const c of extraColumns) extra[c.key] = (row[c.header] ?? '').trim()
  const nama = g('nama')
  return {
    id: randomUUID(),
    sku: g('sku'),
    nama,
    kategori: g('kategori'),
    varian: g('varian'),
    berat: g('berat'),
    stok: toNumber(g('stok'), 'stok'),
    modal: toNumber(g('modal'), 'modal'),
    hargaJual: toNumber(g('hargaJual'), 'hargaJual'),
    hargaCampaign: toNumber(g('hargaCampaign'), 'hargaCampaign'),
    diskon: toNumber(g('diskon'), 'diskon'),
    manfaat: g('manfaat'),
    isiPaket: g('isiPaket'),
    caraPakai: g('caraPakai'),
    catatan: g('catatan'),
    fotoRaw: g('foto'),
    extra,
    judul: nama,
    deskripsi: ''
  }
}

export interface ImportResult {
  products: Product[]
  extraColumns: { key: string; header: string }[]
  sheetName: string
  photoDir: string
}

export function importCatalogFile(filePath: string, mapping: ColumnMapping, opts: { sheetName?: string; photoDir?: string } = {}): ImportResult {
  if (!mapping.sku) throw new UserError('Kolom SKU belum dipilih di pemetaan kolom.')
  if (!mapping.nama) throw new UserError('Kolom nama produk belum dipilih di pemetaan kolom.')
  if (!mapping.hargaJual) throw new UserError('Kolom harga jual belum dipilih di pemetaan kolom.')
  const data = readSheet(filePath, opts.sheetName)
  for (const [k, h] of Object.entries(mapping)) {
    if (h && !data.headers.includes(h)) throw new UserError(`Kolom "${h}" untuk ${CATALOG_FIELDS.find((f) => f.key === k)?.label ?? k} tidak ada di file.`)
  }
  const mapped = new Set(Object.values(mapping).filter(Boolean))
  const usedKeys = new Set<string>()
  const extraColumns = data.headers
    .filter((h) => !mapped.has(h) && data.rows.some((r) => (r[h] ?? '').trim() !== ''))
    .map((h) => {
      let key = columnKey(h)
      let i = 2
      while (usedKeys.has(key)) key = `${columnKey(h)}_${i++}`
      usedKeys.add(key)
      return { key, header: h }
    })
  const photoDir = opts.photoDir && fs.existsSync(opts.photoDir) ? opts.photoDir : ''
  const baseDir = path.dirname(filePath)
  const cache = new DirCache()
  const products: Product[] = data.rows.map((row) => {
    const p = rowToProduct(row, mapping, extraColumns)
    const r = resolvePhotos(p.fotoRaw, p.sku, { photoDir, baseDir, cache })
    return { ...p, foto: r.foto, fotoMissing: r.missing }
  })
  if (products.length === 0) throw new UserError('File katalog tidak berisi baris produk.')
  return { products, extraColumns, sheetName: data.sheetName, photoDir }
}

/** Cari ulang foto semua produk (mis. setelah folder foto diganti atau file foto ditambahkan). */
export function recheckPhotos(products: Product[], photoDir: string, sourceFile: string): Product[] {
  const cache = new DirCache()
  const baseDir = sourceFile ? path.dirname(sourceFile) : undefined
  const dir = photoDir && fs.existsSync(photoDir) ? photoDir : undefined
  return products.map((p) => {
    const r = resolvePhotos(p.fotoRaw, p.sku, { photoDir: dir, baseDir, cache })
    return { ...p, foto: r.foto, fotoMissing: r.missing, hasilFoto: p.hasilFoto?.filter((f) => fs.existsSync(f)) }
  })
}

// ---------------------------------------------------------------------------
// Contoh katalog untuk pengguna baru
// ---------------------------------------------------------------------------

export const SAMPLE_HEADERS = ['SKU', 'Nama Produk', 'Kategori', 'Varian', 'Modal', 'Harga Jual', 'Stok', 'Berat (gram)', 'Foto', 'Diskon', 'Manfaat', 'Isi Paket', 'Cara Pakai', 'Catatan', 'Bahan']

interface SampleRow {
  sku: string
  nama: string
  kategori: string
  varian: string
  modal: number
  harga: number
  stok: number
  berat: number
  diskon: number | ''
  manfaat: string
  isi: string
  cara: string
  catatan: string
  bahan: string
  colors: [string, string]
  shape: 'botol' | 'tabung' | 'kotak' | 'lingkaran'
  photos: { w: number; h: number }[]
}

const SAMPLE_ROWS: SampleRow[] = [
  {
    sku: 'SRM-VITC-20',
    nama: 'Serum Vitamin C Brightening',
    kategori: 'Perawatan Wajah',
    varian: '20ml',
    modal: 32000,
    harga: 89000,
    stok: 120,
    berat: 80,
    diskon: 20,
    manfaat: '- Membantu mencerahkan kulit kusam\n- Menyamarkan noda bekas jerawat\n- Tekstur ringan, cepat meresap',
    isi: '- 1x Serum Vitamin C 20ml\n- 1x Pipet',
    cara: '- Teteskan 2–3 tetes setelah toner\n- Ratakan ke wajah, pakai pagi dan malam',
    catatan: '- Lakukan uji tempel sebelum pemakaian pertama',
    bahan: 'Niacinamide, Vitamin C',
    colors: ['#FDE68A', '#F59E0B'],
    shape: 'botol',
    photos: [
      { w: 1200, h: 1500 },
      { w: 1600, h: 1000 }
    ]
  },
  {
    sku: 'TMB-STL-500',
    nama: 'Tumbler Stainless Tahan Panas Dingin',
    kategori: 'Peralatan Minum',
    varian: '500ml Hitam',
    modal: 38000,
    harga: 75000,
    stok: 60,
    berat: 350,
    diskon: 15,
    manfaat: '- Menjaga minuman panas hingga 12 jam\n- Bahan stainless food grade\n- Tutup anti bocor',
    isi: '- 1x Tumbler 500ml\n- 1x Sedotan stainless',
    cara: '- Cuci sebelum pemakaian pertama\n- Jangan dimasukkan ke microwave',
    catatan: '',
    bahan: 'Stainless steel 304',
    colors: ['#CBD5E1', '#334155'],
    shape: 'tabung',
    photos: [{ w: 1000, h: 1400 }]
  },
  {
    sku: 'KAOS-CTN-L',
    nama: 'Kaos Polos Cotton Combed 30s',
    kategori: 'Fashion Pria',
    varian: 'L Putih',
    modal: 27000,
    harga: 45000,
    stok: 200,
    berat: 180,
    diskon: '',
    manfaat: '- Bahan adem dan menyerap keringat\n- Jahitan rapi, tidak mudah melar',
    isi: '- 1x Kaos',
    cara: '- Cuci dengan air dingin\n- Setrika suhu sedang',
    catatan: '- Warna dapat sedikit berbeda karena pencahayaan foto',
    bahan: 'Cotton combed 30s',
    colors: ['#E0F2FE', '#0EA5E9'],
    shape: 'kotak',
    photos: [
      { w: 1500, h: 1500 },
      { w: 1500, h: 1000 }
    ]
  },
  {
    sku: 'HJB-VOAL-01',
    nama: 'Hijab Segi Empat Voal Premium',
    kategori: 'Fashion Muslim',
    varian: 'Dusty Pink',
    modal: 22000,
    harga: 39000,
    stok: 85,
    berat: 100,
    diskon: 10,
    manfaat: '- Mudah dibentuk, tidak licin\n- Tidak menerawang',
    isi: '- 1x Hijab segi empat 115×115 cm',
    cara: '- Cuci tangan dengan deterjen lembut',
    catatan: '',
    bahan: 'Voal',
    colors: ['#FCE7F3', '#DB2777'],
    shape: 'lingkaran',
    photos: [{ w: 1100, h: 1100 }]
  },
  {
    sku: 'LMP-LED-SNS',
    nama: 'Lampu LED Sensor Gerak Tanpa Kabel',
    kategori: 'Perlengkapan Rumah',
    varian: 'Putih',
    modal: 41000,
    harga: 59000,
    stok: 40,
    berat: 150,
    diskon: 25,
    manfaat: '- Menyala otomatis saat ada gerakan\n- Baterai isi ulang USB',
    isi: '- 1x Lampu LED\n- 1x Kabel USB\n- 1x Magnet tempel',
    cara: '- Isi daya hingga penuh\n- Tempel di lemari, tangga, atau lorong',
    catatan: '- Garansi 7 hari untuk kerusakan pabrik',
    bahan: 'ABS',
    colors: ['#DCFCE7', '#16A34A'],
    shape: 'kotak',
    photos: [{ w: 1400, h: 900 }]
  }
]

/** Tulis contoh katalog .xlsx dan folder contoh foto agar batch foto bisa langsung dicoba. */
export async function createSampleCatalog(dir: string): Promise<{ catalogPath: string; photoDir: string; count: number }> {
  if (!dir) throw new UserError('Pilih folder untuk menyimpan contoh katalog.')
  const photoDir = path.join(dir, 'contoh-foto-produk')
  fs.mkdirSync(photoDir, { recursive: true })
  const rows: Record<string, unknown>[] = []
  for (const r of SAMPLE_ROWS) {
    const names: string[] = []
    for (let i = 0; i < r.photos.length; i++) {
      const name = i === 0 ? `${r.sku.toLowerCase()}.jpg` : `${r.sku.toLowerCase()}-${i + 1}.jpg`
      await makeSampleProductPhoto(path.join(photoDir, name), { width: r.photos[i].w, height: r.photos[i].h, colors: r.colors, shape: r.shape, label: `${r.nama}\n${r.varian}` })
      names.push(name)
    }
    rows.push({
      SKU: r.sku,
      'Nama Produk': r.nama,
      Kategori: r.kategori,
      Varian: r.varian,
      Modal: r.modal,
      'Harga Jual': r.harga,
      Stok: r.stok,
      'Berat (gram)': r.berat,
      Foto: names.join('; '),
      Diskon: r.diskon,
      Manfaat: r.manfaat,
      'Isi Paket': r.isi,
      'Cara Pakai': r.cara,
      Catatan: r.catatan,
      Bahan: r.bahan
    })
  }
  const catalogPath = writeSheet(path.join(dir, 'contoh-katalog-seller.xlsx'), SAMPLE_HEADERS, rows, 'Katalog')
  return { catalogPath, photoDir, count: rows.length }
}
