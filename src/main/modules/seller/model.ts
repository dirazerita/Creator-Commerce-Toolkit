// Model & logika murni Seller Listing & Promo Batch Studio.
// File ini TIDAK boleh mengimpor modul Node/Electron: dipakai main process, renderer, dan tes.
import { MARGIN_FORMULAS, calculateMargin, type MarginResult } from '@shared/margin'
import { formatDateId, formatRupiah, renderTemplate, tidyText, type TemplateVars } from '@shared/template'
import { TITLE_LIMITS } from '@shared/constants'
import { BUILTIN_TEMPLATES } from '@shared/templates-builtin'

export { MARGIN_FORMULAS }

// ---------------------------------------------------------------------------
// Tipe data
// ---------------------------------------------------------------------------

export type CatalogField =
  | 'sku'
  | 'nama'
  | 'kategori'
  | 'modal'
  | 'hargaJual'
  | 'stok'
  | 'berat'
  | 'foto'
  | 'varian'
  | 'manfaat'
  | 'isiPaket'
  | 'caraPakai'
  | 'catatan'
  | 'hargaCampaign'
  | 'diskon'

export type ColumnMapping = Partial<Record<CatalogField, string>>

export interface CostSettings {
  /** Biaya platform/admin marketplace dalam persen dari harga jual. */
  biayaPlatformPersen: number
  subsidiOngkir: number
  biayaKemasan: number
  biayaLain: number
  marginMinPersen: number
}

export type CostOverride = Partial<CostSettings>

export interface Product {
  id: string
  sku: string
  nama: string
  kategori: string
  varian: string
  berat: string
  stok: number | null
  modal: number | null
  hargaJual: number | null
  /** Harga campaign manual (opsional). Jika kosong dihitung dari diskon. */
  hargaCampaign: number | null
  /** Diskon campaign dalam persen. */
  diskon: number | null
  manfaat: string
  isiPaket: string
  caraPakai: string
  catatan: string
  /** Isi kolom foto apa adanya dari file katalog. */
  fotoRaw: string
  /** Path foto asli yang ditemukan. */
  foto: string[]
  /** Entri foto yang tidak ditemukan. */
  fotoMissing: string[]
  /** Kolom tambahan katalog → nilai (kunci variabel template). */
  extra: Record<string, string>
  judul: string
  deskripsi: string
  /** Biaya khusus SKU ini (menimpa pengaturan global). */
  biaya?: CostOverride
  /** Hasil batch foto terakhir. */
  hasilFoto?: string[]
}

export interface Baseline {
  hargaJual: number | null
  hargaCampaign: number | null
  judul: string
  deskripsi: string
  fotoCount: number
}

export type Corner = 'kiri-atas' | 'kanan-atas' | 'kiri-bawah' | 'kanan-bawah'

export interface PhotoOptions {
  preset: '1024' | '800' | '1200' | 'custom'
  width: number
  height: number
  fit: 'crop' | 'putih' | 'blur'
  background: string
  frame: { enabled: boolean; color: string; thicknessPct: number; label: string; labelColor: string; position: 'atas' | 'bawah' }
  badge: { enabled: boolean; source: 'sku' | 'tetap'; value: number; position: Corner; color: string; textColor: string; shape: 'lingkaran' | 'kotak'; sizePct: number }
  watermark: { enabled: boolean; mode: 'logo' | 'teks'; logoPath: string; text: string; position: Corner | 'tengah'; sizePct: number; opacity: number }
  format: 'jpg' | 'webp'
  quality: number
  rename: boolean
  folderPerSku: boolean
}

export interface ExportColumn {
  field: string
  header: string
}

export interface ExportTemplate {
  id: string
  name: string
  builtin?: boolean
  columns: ExportColumn[]
}

export interface BackupMeta {
  id: string
  createdAt: number
  reason: string
  file: string
  count: number
}

export interface SellerProjectData {
  version: 1
  sourceFile: string
  sheetName: string
  photoDir: string
  mapping: ColumnMapping
  extraColumns: { key: string; header: string }[]
  products: Product[]
  baseline: Record<string, Baseline>
  costs: CostSettings
  titleTemplate: string
  descTemplate: string
  titlePlatform: string
  titleLimits: Record<string, number>
  forbiddenWords: string[]
  storeName: string
  photo: PhotoOptions
  photoOutputDir: string
  lastPhotoJobId?: string
  backups: BackupMeta[]
  lastBackup?: { meta: BackupMeta; products: Product[] }
}

export interface SellerProject {
  id: string
  name: string
  data: SellerProjectData
  createdAt: number
  updatedAt: number
}

export interface SellerProjectMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  skuCount: number
}

export interface SellerConfig {
  exportTemplates: ExportTemplate[]
  titleLimits: Record<string, number>
  forbiddenWords: string[]
  costs: CostSettings
  photo: PhotoOptions
  titleTemplate: string
  descTemplate: string
  storeName: string
}

export interface SheetPreview {
  filePath: string
  headers: string[]
  rows: Record<string, string>[]
  rowCount: number
  sheetNames: string[]
  sheetName: string
  mapping: ColumnMapping
}

export interface ImportRequest {
  filePath: string
  sheetName?: string
  mapping: ColumnMapping
  photoDir?: string
  name?: string
  /** Isi ulang proyek yang sudah ada (data lama dibackup). */
  projectId?: string
}

export interface PriceHistoryRow {
  id: number
  sku: string
  before: number | null
  after: number | null
  note: string
  createdAt: number
}

export interface PhotoPayload {
  productId: string
  sku: string
  nama: string
  photos: string[]
  discount: number | null
}

export interface PreviewResult {
  before: string
  after: string
  width: number
  height: number
  bytes: number
  beforeBytes: number
}

// ---------------------------------------------------------------------------
// Bawaan
// ---------------------------------------------------------------------------

export const CATALOG_FIELDS: { key: CatalogField; label: string; required?: boolean; numeric?: boolean; candidates: string[] }[] = [
  { key: 'sku', label: 'SKU', required: true, candidates: ['sku', 'kode sku', 'seller sku', 'sku induk', 'kode produk', 'kode barang', 'kode', 'product code', 'item code', 'sku id'] },
  { key: 'nama', label: 'Nama produk', required: true, candidates: ['nama produk', 'nama barang', 'product name', 'nama', 'produk', 'name', 'item name', 'judul produk', 'title'] },
  { key: 'kategori', label: 'Kategori', candidates: ['kategori', 'kategori produk', 'category', 'jenis'] },
  { key: 'modal', label: 'Modal (HPP)', numeric: true, candidates: ['modal', 'harga modal', 'hpp', 'harga pokok', 'harga beli', 'cost', 'cost price', 'modal hpp'] },
  { key: 'hargaJual', label: 'Harga jual', required: true, numeric: true, candidates: ['harga jual', 'harga normal', 'harga', 'price', 'selling price', 'harga satuan', 'normal price'] },
  { key: 'stok', label: 'Stok', numeric: true, candidates: ['stok', 'stock', 'qty', 'kuantitas', 'jumlah stok', 'quantity'] },
  { key: 'berat', label: 'Berat', candidates: ['berat', 'berat gram', 'berat (gram)', 'weight', 'berat gr'] },
  { key: 'foto', label: 'Foto', candidates: ['foto', 'nama foto', 'file foto', 'foto produk', 'gambar', 'image', 'images', 'photo', 'photos', 'foto sampul'] },
  { key: 'varian', label: 'Varian', candidates: ['varian', 'variasi', 'variant', 'variation', 'ukuran', 'warna', 'size'] },
  { key: 'manfaat', label: 'Manfaat', candidates: ['manfaat', 'keunggulan', 'benefit', 'benefits', 'kelebihan', 'fitur'] },
  { key: 'isiPaket', label: 'Isi paket', candidates: ['isi paket', 'isi_paket', 'isi kemasan', 'kelengkapan', 'package content', 'in the box'] },
  { key: 'caraPakai', label: 'Cara pakai', candidates: ['cara pakai', 'cara_pakai', 'cara penggunaan', 'petunjuk pemakaian', 'how to use', 'aturan pakai'] },
  { key: 'catatan', label: 'Catatan', candidates: ['catatan', 'keterangan', 'note', 'notes'] },
  { key: 'hargaCampaign', label: 'Harga campaign', numeric: true, candidates: ['harga campaign', 'harga_campaign', 'harga promo', 'harga diskon', 'harga flash sale', 'promo price', 'sale price', 'campaign price'] },
  { key: 'diskon', label: 'Diskon %', numeric: true, candidates: ['diskon', 'diskon persen', 'diskon %', 'discount', 'potongan', 'diskon campaign'] }
]

/** Urutan penebakan kolom: kolom yang lebih spesifik dulu agar tidak "dicuri" kolom umum. */
export const GUESS_ORDER: CatalogField[] = ['sku', 'foto', 'hargaCampaign', 'modal', 'hargaJual', 'diskon', 'nama', 'kategori', 'stok', 'berat', 'varian', 'manfaat', 'isiPaket', 'caraPakai', 'catatan']

export const DEFAULT_COSTS: CostSettings = {
  biayaPlatformPersen: 8,
  subsidiOngkir: 0,
  biayaKemasan: 1000,
  biayaLain: 0,
  marginMinPersen: 15
}

export const PHOTO_PRESETS: { id: PhotoOptions['preset']; label: string; width: number; height: number }[] = [
  { id: '1024', label: '1024 × 1024 (umum marketplace)', width: 1024, height: 1024 },
  { id: '800', label: '800 × 800 (ringan)', width: 800, height: 800 },
  { id: '1200', label: '1200 × 1200 (tajam)', width: 1200, height: 1200 },
  { id: 'custom', label: 'Ukuran sendiri', width: 1024, height: 1024 }
]

export const DEFAULT_PHOTO: PhotoOptions = {
  preset: '1024',
  width: 1024,
  height: 1024,
  fit: 'putih',
  background: '#FFFFFF',
  frame: { enabled: false, color: '#E11D48', thicknessPct: 2.5, label: '12.12 SALE', labelColor: '#FFFFFF', position: 'bawah' },
  badge: { enabled: false, source: 'sku', value: 20, position: 'kanan-atas', color: '#E11D48', textColor: '#FFFFFF', shape: 'lingkaran', sizePct: 22 },
  watermark: { enabled: false, mode: 'teks', logoPath: '', text: '', position: 'kiri-bawah', sizePct: 18, opacity: 0.6 },
  format: 'jpg',
  quality: 85,
  rename: true,
  folderPerSku: false
}

const builtinContent = (id: string, fallback: string) => BUILTIN_TEMPLATES.find((t) => t.id === id)?.content ?? fallback

export const DEFAULT_TITLE_TEMPLATE = builtinContent('judul-produk-shopee', '{nama_produk} {varian}')
export const DEFAULT_DESC_TEMPLATE = builtinContent('deskripsi-lengkap', '{nama_produk}\n\n{manfaat}')

export const EXPORT_FIELDS: { key: string; label: string; header: string }[] = [
  { key: 'sku', label: 'SKU', header: 'SKU' },
  { key: 'nama_produk', label: 'Nama produk (asli)', header: 'Nama Produk' },
  { key: 'judul', label: 'Judul hasil generator', header: 'Judul' },
  { key: 'deskripsi', label: 'Deskripsi hasil generator', header: 'Deskripsi' },
  { key: 'kategori', label: 'Kategori', header: 'Kategori' },
  { key: 'varian', label: 'Varian', header: 'Varian' },
  { key: 'berat', label: 'Berat', header: 'Berat' },
  { key: 'stok', label: 'Stok', header: 'Stok' },
  { key: 'modal', label: 'Modal', header: 'Modal' },
  { key: 'harga_jual', label: 'Harga jual normal', header: 'Harga Jual' },
  { key: 'harga_campaign', label: 'Harga campaign (efektif)', header: 'Harga Campaign' },
  { key: 'harga_coret', label: 'Harga coret', header: 'Harga Coret' },
  { key: 'diskon', label: 'Diskon %', header: 'Diskon %' },
  { key: 'biaya_platform', label: 'Biaya platform (Rp)', header: 'Biaya Platform' },
  { key: 'total_biaya', label: 'Total biaya (Rp)', header: 'Total Biaya' },
  { key: 'margin_rp', label: 'Margin Rp', header: 'Margin Rp' },
  { key: 'margin_persen', label: 'Margin %', header: 'Margin %' },
  { key: 'harga_minimum', label: 'Saran harga minimum', header: 'Harga Minimum' },
  { key: 'status_margin', label: 'Status margin', header: 'Status Margin' },
  { key: 'foto_hasil', label: 'Semua foto hasil (dipisah ;)', header: 'Foto' },
  { key: 'foto_1', label: 'Foto hasil 1', header: 'Foto 1' },
  { key: 'foto_2', label: 'Foto hasil 2', header: 'Foto 2' },
  { key: 'foto_3', label: 'Foto hasil 3', header: 'Foto 3' },
  { key: 'foto_4', label: 'Foto hasil 4', header: 'Foto 4' },
  { key: 'foto_5', label: 'Foto hasil 5', header: 'Foto 5' },
  { key: 'nama_file_foto', label: 'Nama file foto hasil (tanpa folder)', header: 'Nama File Foto' },
  { key: 'foto_asli', label: 'Foto asli (dipisah ;)', header: 'Foto Asli' },
  { key: 'manfaat', label: 'Manfaat', header: 'Manfaat' },
  { key: 'isi_paket', label: 'Isi paket', header: 'Isi Paket' },
  { key: 'cara_pakai', label: 'Cara pakai', header: 'Cara Pakai' },
  { key: 'catatan', label: 'Catatan', header: 'Catatan' }
]

export const BUILTIN_EXPORT_TEMPLATES: ExportTemplate[] = [
  {
    id: 'builtin:lengkap',
    name: 'Katalog lengkap (semua data olahan)',
    builtin: true,
    columns: ['sku', 'nama_produk', 'judul', 'deskripsi', 'kategori', 'varian', 'berat', 'stok', 'modal', 'harga_jual', 'harga_campaign', 'diskon', 'margin_rp', 'margin_persen', 'harga_minimum', 'status_margin', 'foto_hasil'].map(col)
  },
  {
    id: 'builtin:generik',
    name: 'Unggah generik (judul, deskripsi, harga, stok, foto)',
    builtin: true,
    columns: [
      { field: 'sku', header: 'SKU' },
      { field: 'judul', header: 'Nama Produk' },
      { field: 'deskripsi', header: 'Deskripsi Produk' },
      { field: 'kategori', header: 'Kategori' },
      { field: 'harga_jual', header: 'Harga' },
      { field: 'harga_campaign', header: 'Harga Promo' },
      { field: 'stok', header: 'Stok' },
      { field: 'berat', header: 'Berat (gram)' },
      { field: 'nama_file_foto', header: 'Foto Sampul' },
      { field: 'foto_2', header: 'Foto 2' },
      { field: 'foto_3', header: 'Foto 3' }
    ]
  },
  {
    id: 'builtin:harga',
    name: 'Daftar harga & margin',
    builtin: true,
    columns: ['sku', 'nama_produk', 'modal', 'harga_jual', 'harga_coret', 'harga_campaign', 'diskon', 'biaya_platform', 'total_biaya', 'margin_rp', 'margin_persen', 'harga_minimum', 'status_margin'].map(col)
  }
]

function col(field: string): ExportColumn {
  return { field, header: EXPORT_FIELDS.find((f) => f.key === field)?.header ?? field }
}

export function defaultConfig(): SellerConfig {
  return {
    exportTemplates: [],
    titleLimits: { ...TITLE_LIMITS },
    forbiddenWords: [],
    costs: { ...DEFAULT_COSTS },
    photo: structuredClone(DEFAULT_PHOTO),
    titleTemplate: DEFAULT_TITLE_TEMPLATE,
    descTemplate: DEFAULT_DESC_TEMPLATE,
    storeName: ''
  }
}

/** Lengkapi konfigurasi yang tersimpan dengan nilai bawaan (agar versi lama tetap terbaca). */
export function normalizeConfig(c: Partial<SellerConfig> | null | undefined): SellerConfig {
  const d = defaultConfig()
  const x = c ?? {}
  return {
    exportTemplates: Array.isArray(x.exportTemplates) ? x.exportTemplates.filter((t) => t && Array.isArray(t.columns)) : [],
    titleLimits: x.titleLimits && typeof x.titleLimits === 'object' ? { ...x.titleLimits } : d.titleLimits,
    forbiddenWords: Array.isArray(x.forbiddenWords) ? x.forbiddenWords.map(String) : [],
    costs: { ...d.costs, ...(x.costs ?? {}) },
    photo: normalizePhotoOptions(x.photo),
    titleTemplate: typeof x.titleTemplate === 'string' && x.titleTemplate.trim() ? x.titleTemplate : d.titleTemplate,
    descTemplate: typeof x.descTemplate === 'string' && x.descTemplate.trim() ? x.descTemplate : d.descTemplate,
    storeName: typeof x.storeName === 'string' ? x.storeName : ''
  }
}

export function normalizePhotoOptions(p: Partial<PhotoOptions> | null | undefined): PhotoOptions {
  const d = DEFAULT_PHOTO
  const x = (p ?? {}) as Partial<PhotoOptions>
  return {
    ...d,
    ...x,
    frame: { ...d.frame, ...(x.frame ?? {}) },
    badge: { ...d.badge, ...(x.badge ?? {}) },
    watermark: { ...d.watermark, ...(x.watermark ?? {}) }
  }
}

export function newProjectData(config: SellerConfig, partial: Partial<SellerProjectData> = {}): SellerProjectData {
  return {
    version: 1,
    sourceFile: '',
    sheetName: '',
    photoDir: '',
    mapping: {},
    extraColumns: [],
    products: [],
    baseline: {},
    costs: { ...config.costs },
    titleTemplate: config.titleTemplate,
    descTemplate: config.descTemplate,
    titlePlatform: Object.keys(config.titleLimits)[0] ?? 'Shopee',
    titleLimits: { ...config.titleLimits },
    forbiddenWords: [...config.forbiddenWords],
    storeName: config.storeName,
    photo: structuredClone(config.photo),
    photoOutputDir: '',
    backups: [],
    ...partial
  }
}

export function makeBaseline(products: Product[]): Record<string, Baseline> {
  const out: Record<string, Baseline> = {}
  for (const p of products) {
    out[p.id] = { hargaJual: p.hargaJual, hargaCampaign: effectivePriceOrNull(p), judul: p.judul, deskripsi: p.deskripsi, fotoCount: p.foto.length }
  }
  return out
}

// ---------------------------------------------------------------------------
// Angka & harga
// ---------------------------------------------------------------------------

export function isNum(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

/** Diskon efektif dalam persen (dari diskon atau harga campaign). */
export function effectiveDiscount(p: Pick<Product, 'hargaJual' | 'hargaCampaign' | 'diskon'>): number {
  const hj = p.hargaJual ?? 0
  if (isNum(p.hargaCampaign) && p.hargaCampaign > 0 && hj > 0) return Math.max(0, ((hj - p.hargaCampaign) / hj) * 100)
  if (isNum(p.diskon) && p.diskon > 0) return Math.min(100, p.diskon)
  return 0
}

/** Harga yang benar-benar dibayar pembeli (harga campaign bila ada, jika tidak harga jual). */
export function effectivePrice(p: Pick<Product, 'hargaJual' | 'hargaCampaign' | 'diskon'>): number {
  const hj = p.hargaJual ?? 0
  if (isNum(p.hargaCampaign) && p.hargaCampaign > 0) return Math.round(p.hargaCampaign)
  if (isNum(p.diskon) && p.diskon > 0) return Math.round(hj * (1 - Math.min(100, p.diskon) / 100))
  return Math.round(hj)
}

function effectivePriceOrNull(p: Product): number | null {
  return p.hargaJual === null && p.hargaCampaign === null ? null : effectivePrice(p)
}

export function effectiveCosts(p: Product, costs: CostSettings): CostSettings {
  const o = p.biaya ?? {}
  const pick = (k: keyof CostSettings) => (isNum(o[k]) ? (o[k] as number) : costs[k])
  return {
    biayaPlatformPersen: pick('biayaPlatformPersen'),
    subsidiOngkir: pick('subsidiOngkir'),
    biayaKemasan: pick('biayaKemasan'),
    biayaLain: pick('biayaLain'),
    marginMinPersen: pick('marginMinPersen')
  }
}

export function marginFor(p: Product, costs: CostSettings): MarginResult {
  const c = effectiveCosts(p, costs)
  const r = calculateMargin({
    modal: p.modal ?? 0,
    hargaJual: p.hargaJual ?? 0,
    diskonPersen: p.diskon ?? 0,
    hargaCampaign: isNum(p.hargaCampaign) && p.hargaCampaign > 0 ? p.hargaCampaign : undefined,
    biayaPlatformPersen: c.biayaPlatformPersen,
    subsidiOngkir: c.subsidiOngkir,
    biayaKemasan: c.biayaKemasan,
    biayaLain: c.biayaLain,
    marginMinPersen: c.marginMinPersen
  })
  if (p.modal === null && r.status !== 'tidak_valid') {
    return { ...r, status: 'tidak_valid', catatan: ['Modal belum diisi, margin belum bisa dipastikan.', ...r.catatan] }
  }
  return r
}

export function roundTo(n: number, step: number): number {
  if (!(step > 1)) return Math.round(n)
  return Math.round(n / step) * step
}

export interface CampaignChange {
  productId: string
  sku: string
  before: number | null
  after: number | null
}

/**
 * Terapkan diskon campaign ke SKU terpilih. mode 'set' mengisi diskon & harga campaign,
 * mode 'reset' mengembalikan ke harga normal. Mengembalikan daftar perubahan harga untuk riwayat.
 */
export function applyCampaign(products: Product[], opts: { ids?: string[] | null; mode: 'set' | 'reset'; diskon?: number; rounding?: number }): { products: Product[]; changes: CampaignChange[] } {
  const sel = opts.ids && opts.ids.length ? new Set(opts.ids) : null
  const changes: CampaignChange[] = []
  const next = products.map((p) => {
    if (sel && !sel.has(p.id)) return p
    const before = p.hargaJual === null ? null : effectivePrice(p)
    let q: Product
    if (opts.mode === 'reset') {
      q = { ...p, hargaCampaign: null, diskon: null }
    } else {
      const d = Math.min(95, Math.max(0, Number(opts.diskon) || 0))
      if (!isNum(p.hargaJual) || p.hargaJual <= 0) return p
      const price = roundTo(p.hargaJual * (1 - d / 100), opts.rounding ?? 100)
      q = { ...p, diskon: d > 0 ? d : null, hargaCampaign: d > 0 ? price : null }
    }
    const after = q.hargaJual === null ? null : effectivePrice(q)
    if (before !== after) changes.push({ productId: p.id, sku: p.sku, before, after })
    return q
  })
  return { products: next, changes }
}

// ---------------------------------------------------------------------------
// Validasi
// ---------------------------------------------------------------------------

export interface Issue {
  level: 'error' | 'warning'
  field: string
  message: string
}

export function validateProducts(products: Product[]): Record<string, Issue[]> {
  const out: Record<string, Issue[]> = {}
  const count = new Map<string, number>()
  for (const p of products) {
    const k = p.sku.trim().toLowerCase()
    if (k) count.set(k, (count.get(k) ?? 0) + 1)
  }
  for (const p of products) {
    const issues: Issue[] = []
    const sku = p.sku.trim()
    if (!sku) issues.push({ level: 'error', field: 'sku', message: 'SKU kosong.' })
    else if ((count.get(sku.toLowerCase()) ?? 0) > 1) issues.push({ level: 'error', field: 'sku', message: `SKU "${sku}" dobel (dipakai lebih dari satu baris).` })
    if (!p.nama.trim()) issues.push({ level: 'warning', field: 'nama', message: 'Nama produk kosong.' })
    if (!isNum(p.hargaJual) || p.hargaJual <= 0) issues.push({ level: 'error', field: 'hargaJual', message: 'Harga jual kosong atau nol.' })
    if (p.modal === null) issues.push({ level: 'warning', field: 'modal', message: 'Modal kosong, margin tidak bisa dihitung.' })
    for (const m of p.fotoMissing) issues.push({ level: 'error', field: 'foto', message: `Foto tidak ditemukan: ${m}` })
    if (p.foto.length === 0 && p.fotoMissing.length === 0) issues.push({ level: 'warning', field: 'foto', message: 'Belum ada foto.' })
    if (isNum(p.hargaCampaign) && isNum(p.hargaJual) && p.hargaCampaign > p.hargaJual) issues.push({ level: 'warning', field: 'hargaCampaign', message: 'Harga campaign lebih tinggi dari harga jual normal.' })
    if (issues.length) out[p.id] = issues
  }
  return out
}

export function summarizeIssues(map: Record<string, Issue[]>): { errors: number; warnings: number; rowsWithError: number; byType: Record<string, number> } {
  let errors = 0
  let warnings = 0
  let rowsWithError = 0
  const byType: Record<string, number> = {}
  for (const list of Object.values(map)) {
    if (list.some((i) => i.level === 'error')) rowsWithError++
    for (const i of list) {
      if (i.level === 'error') errors++
      else warnings++
      const key = i.message.startsWith('Foto tidak ditemukan') ? 'Foto tidak ditemukan' : i.message.startsWith('SKU "') ? 'SKU dobel' : i.message
      byType[key] = (byType[key] ?? 0) + 1
    }
  }
  return { errors, warnings, rowsWithError, byType }
}

// ---------------------------------------------------------------------------
// Judul & deskripsi
// ---------------------------------------------------------------------------

/** Ubah nama kolom katalog menjadi kunci variabel template: "Bahan Utama" → bahan_utama. */
export function columnKey(header: string): string {
  return (
    header
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'kolom'
  )
}

export function formatBerat(berat: string): string {
  const s = berat.trim()
  if (/^\d+([.,]\d+)?$/.test(s)) return `${s} gram`
  return s
}

export function productVars(p: Product, ctx: { storeName?: string; date?: Date } = {}): TemplateVars {
  const price = effectivePrice(p)
  const disc = effectiveDiscount(p)
  const hasDisc = disc > 0 && isNum(p.hargaJual) && price < p.hargaJual
  return {
    ...p.extra,
    sku: p.sku,
    nama_produk: p.nama,
    kategori: p.kategori,
    varian: p.varian,
    berat: formatBerat(p.berat),
    stok: p.stok === null ? '' : String(p.stok),
    harga: isNum(p.hargaJual) ? formatRupiah(price) : '',
    harga_coret: hasDisc ? formatRupiah(p.hargaJual) : '',
    diskon: hasDisc ? `${Math.round(disc)}%` : '',
    modal: isNum(p.modal) ? formatRupiah(p.modal) : '',
    manfaat: p.manfaat,
    isi_paket: p.isiPaket,
    cara_pakai: p.caraPakai,
    catatan: p.catatan,
    toko: ctx.storeName ?? '',
    tanggal: formatDateId(ctx.date ?? new Date())
  }
}

/** Variabel yang tersedia untuk proyek ini (bawaan + kolom tambahan katalog). */
export function availableVariables(extraColumns: { key: string; header: string }[]): { key: string; label: string }[] {
  return [
    { key: 'sku', label: 'SKU' },
    { key: 'nama_produk', label: 'Nama produk' },
    { key: 'kategori', label: 'Kategori' },
    { key: 'varian', label: 'Varian' },
    { key: 'berat', label: 'Berat' },
    { key: 'stok', label: 'Stok' },
    { key: 'harga', label: 'Harga (campaign bila ada)' },
    { key: 'harga_coret', label: 'Harga coret' },
    { key: 'diskon', label: 'Diskon' },
    { key: 'manfaat', label: 'Manfaat' },
    { key: 'isi_paket', label: 'Isi paket' },
    { key: 'cara_pakai', label: 'Cara pakai' },
    { key: 'catatan', label: 'Catatan' },
    { key: 'toko', label: 'Nama toko' },
    { key: 'tanggal', label: 'Tanggal' },
    ...extraColumns.map((c) => ({ key: c.key, label: `Kolom "${c.header}"` }))
  ]
}

/** renderTemplate yang juga mendukung variabel bersarang di teks cadangan, mis. {isi_paket|- 1x {nama_produk}}. */
export function renderNested(template: string, vars: TemplateVars): { text: string; missing: string[] } {
  let text = template
  const missing = new Set<string>()
  for (let i = 0; i < 3; i++) {
    const r = renderTemplate(text, vars)
    r.missing.forEach((m) => missing.add(m))
    if (r.text === text || !/\{[a-zA-Z0-9_]+(\|[^{}]*)?\}/.test(r.text)) {
      text = r.text
      break
    }
    text = r.text
  }
  return { text, missing: [...missing] }
}

export function oneLine(s: string): string {
  return s.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim()
}

export function generateTitle(p: Product, template: string, ctx: { storeName?: string } = {}): { text: string; missing: string[] } {
  const r = renderNested(template, productVars(p, ctx))
  const text = oneLine(r.text)
  return { text: text || p.nama.trim(), missing: r.missing }
}

export function generateDescription(p: Product, template: string, ctx: { storeName?: string } = {}): { text: string; missing: string[] } {
  const r = renderNested(template, productVars(p, ctx))
  return { text: tidyText(r.text), missing: r.missing }
}

export interface TitleCheck {
  length: number
  limit: number
  over: boolean
  overPlatforms: string[]
}

export function checkTitle(title: string, limits: Record<string, number>, platform: string): TitleCheck {
  const length = [...title].length
  const limit = limits[platform] ?? 0
  const overPlatforms = Object.entries(limits)
    .filter(([, l]) => l > 0 && length > l)
    .map(([k]) => k)
  return { length, limit, over: limit > 0 && length > limit, overPlatforms }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function parseWordList(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[\n,;]+/)) {
    const w = raw.trim()
    if (w && !out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w)
  }
  return out
}

/** Kata terlarang/berisiko (daftar dari pengguna) yang muncul di teks, tanpa membedakan huruf besar/kecil. */
export function findForbidden(text: string, words: string[]): string[] {
  if (!text || words.length === 0) return []
  const found: string[] = []
  for (const w of words) {
    const word = w.trim()
    if (!word) continue
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(word)}(?=$|[^\\p{L}\\p{N}])`, 'iu')
    if (re.test(text)) found.push(word)
  }
  return found
}

/** Potong judul ke batas karakter tanpa memotong kata di tengah (bila memungkinkan). */
export function truncateTitle(title: string, limit: number): string {
  const chars = [...title]
  if (limit <= 0 || chars.length <= limit) return title
  const cut = chars.slice(0, limit).join('')
  const lastSpace = cut.lastIndexOf(' ')
  const out = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut
  return out.replace(/[\s,.\-|/]+$/, '').trim()
}

// ---------------------------------------------------------------------------
// Edit massal
// ---------------------------------------------------------------------------

export type BulkOp =
  | { type: 'prefix'; text: string }
  | { type: 'suffix'; text: string }
  | { type: 'replace'; find: string; replace: string; target: 'judul' | 'deskripsi' | 'keduanya'; caseSensitive?: boolean }
  | { type: 'truncate'; limit: number }
  | { type: 'generateTitles'; template: string }
  | { type: 'generateDescriptions'; template: string }
  | { type: 'delete' }
  | { type: 'setCosts'; costs: CostOverride | null }

export const BULK_LABEL: Record<BulkOp['type'], string> = {
  prefix: 'Tambah kata di awal judul',
  suffix: 'Tambah kata di akhir judul',
  replace: 'Ganti kata massal',
  truncate: 'Potong judul ke batas karakter',
  generateTitles: 'Buat judul dari template',
  generateDescriptions: 'Buat deskripsi dari template',
  delete: 'Hapus baris',
  setCosts: 'Ubah biaya per SKU'
}

export function applyBulk(products: Product[], op: BulkOp, ids?: string[] | null, ctx: { storeName?: string } = {}): { products: Product[]; changed: number } {
  const sel = ids && ids.length ? new Set(ids) : null
  const inSel = (p: Product) => !sel || sel.has(p.id)
  if (op.type === 'delete') {
    const next = products.filter((p) => !inSel(p))
    return { products: next, changed: products.length - next.length }
  }
  let changed = 0
  const next = products.map((p) => {
    if (!inSel(p)) return p
    const q = applyOne(p, op, ctx)
    if (q !== p && (q.judul !== p.judul || q.deskripsi !== p.deskripsi || JSON.stringify(q.biaya ?? null) !== JSON.stringify(p.biaya ?? null))) changed++
    return q
  })
  return { products: next, changed }
}

function applyOne(p: Product, op: BulkOp, ctx: { storeName?: string }): Product {
  const title = p.judul.trim() || p.nama.trim()
  switch (op.type) {
    case 'prefix': {
      const t = op.text.trim()
      if (!t || title.toLowerCase().startsWith(t.toLowerCase())) return p
      return { ...p, judul: oneLine(`${t} ${title}`) }
    }
    case 'suffix': {
      const t = op.text.trim()
      if (!t || title.toLowerCase().endsWith(t.toLowerCase())) return p
      return { ...p, judul: oneLine(`${title} ${t}`) }
    }
    case 'replace': {
      if (!op.find) return p
      const re = new RegExp(escapeRegex(op.find), op.caseSensitive ? 'g' : 'gi')
      const rep = (s: string) => s.replace(re, () => op.replace)
      const q = { ...p }
      if (op.target !== 'deskripsi') q.judul = oneLine(rep(title))
      if (op.target !== 'judul') q.deskripsi = tidyText(rep(p.deskripsi))
      return q
    }
    case 'truncate':
      return { ...p, judul: truncateTitle(title, op.limit) }
    case 'generateTitles':
      return { ...p, judul: generateTitle(p, op.template, ctx).text }
    case 'generateDescriptions':
      return { ...p, deskripsi: generateDescription(p, op.template, ctx).text }
    case 'setCosts': {
      if (!op.costs) return { ...p, biaya: undefined }
      const clean: CostOverride = {}
      for (const [k, v] of Object.entries(op.costs)) if (isNum(v)) clean[k as keyof CostSettings] = v
      return { ...p, biaya: Object.keys(clean).length ? clean : undefined }
    }
    default:
      return p
  }
}

// ---------------------------------------------------------------------------
// Ekspor
// ---------------------------------------------------------------------------

const MARGIN_STATUS_TEXT: Record<string, string> = { aman: 'Aman', tipis: 'Margin tipis', negatif: 'Rugi', tidak_valid: 'Data belum lengkap' }

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

export function exportValue(p: Product, field: string, costs: CostSettings): string | number {
  const photos = p.hasilFoto && p.hasilFoto.length ? p.hasilFoto : []
  const m = () => marginFor(p, costs)
  const numOrEmpty = (n: number | null) => (isNum(n) ? n : '')
  if (field.startsWith('extra:')) return p.extra[field.slice(6)] ?? ''
  const fotoN = field.match(/^foto_(\d)$/)
  if (fotoN) return photos[Number(fotoN[1]) - 1] ?? ''
  switch (field) {
    case 'sku':
      return p.sku
    case 'nama_produk':
      return p.nama
    case 'judul':
      return p.judul || p.nama
    case 'deskripsi':
      return p.deskripsi
    case 'kategori':
      return p.kategori
    case 'varian':
      return p.varian
    case 'berat':
      return /^\d+([.,]\d+)?$/.test(p.berat.trim()) ? Number(p.berat.trim().replace(',', '.')) : p.berat
    case 'stok':
      return numOrEmpty(p.stok)
    case 'modal':
      return numOrEmpty(p.modal)
    case 'harga_jual':
      return numOrEmpty(p.hargaJual)
    case 'harga_campaign':
      return isNum(p.hargaJual) ? effectivePrice(p) : ''
    case 'harga_coret':
      return effectiveDiscount(p) > 0 ? numOrEmpty(p.hargaJual) : ''
    case 'diskon': {
      const d = effectiveDiscount(p)
      return d > 0 ? Math.round(d * 10) / 10 : ''
    }
    case 'biaya_platform':
      return m().biayaPlatform
    case 'total_biaya':
      return m().totalBiaya
    case 'margin_rp':
      return m().marginRp
    case 'margin_persen':
      return m().marginPersen
    case 'harga_minimum': {
      const h = m().hargaMinimum
      return Number.isFinite(h) ? h : ''
    }
    case 'status_margin':
      return MARGIN_STATUS_TEXT[m().status] ?? ''
    case 'foto_hasil':
      return photos.join('; ')
    case 'nama_file_foto':
      return photos.map(baseName).join('; ')
    case 'foto_asli':
      return p.foto.join('; ')
    case 'manfaat':
      return p.manfaat
    case 'isi_paket':
      return p.isiPaket
    case 'cara_pakai':
      return p.caraPakai
    case 'catatan':
      return p.catatan
    default:
      return ''
  }
}

export function buildExportRows(products: Product[], template: ExportTemplate, costs: CostSettings): { headers: string[]; rows: Record<string, string | number>[] } {
  const cols = template.columns.filter((c) => c && c.field)
  if (cols.length === 0) throw new Error('Template ekspor belum punya kolom.')
  const used = new Set<string>()
  const headers = cols.map((c) => {
    const base = (c.header || c.field).trim() || c.field
    let h = base
    let i = 2
    while (used.has(h.toLowerCase())) h = `${base} (${i++})`
    used.add(h.toLowerCase())
    return h
  })
  const rows = products.map((p) => {
    const r: Record<string, string | number> = {}
    cols.forEach((c, i) => {
      r[headers[i]] = exportValue(p, c.field, costs)
    })
    return r
  })
  return { headers, rows }
}

export interface ChangeRow {
  SKU: string
  'Nama Produk': string
  Jenis: string
  Sebelum: string | number
  Sesudah: string | number
}

/** Laporan perubahan dibanding data saat impor: harga, judul, deskripsi, foto. */
export function buildChangeReport(data: Pick<SellerProjectData, 'products' | 'baseline'>): ChangeRow[] {
  const rows: ChangeRow[] = []
  for (const p of data.products) {
    const b = data.baseline[p.id]
    const base = { SKU: p.sku, 'Nama Produk': p.nama }
    if (!b) {
      rows.push({ ...base, Jenis: 'Produk baru', Sebelum: '', Sesudah: p.nama })
      continue
    }
    if (b.hargaJual !== p.hargaJual) rows.push({ ...base, Jenis: 'Harga jual', Sebelum: b.hargaJual ?? '', Sesudah: p.hargaJual ?? '' })
    const now = isNum(p.hargaJual) ? effectivePrice(p) : null
    if (b.hargaCampaign !== now) rows.push({ ...base, Jenis: 'Harga tayang (campaign)', Sebelum: b.hargaCampaign ?? '', Sesudah: now ?? '' })
    const judulNow = p.judul || p.nama
    const judulBefore = b.judul || p.nama
    if (judulBefore !== judulNow) rows.push({ ...base, Jenis: 'Judul', Sebelum: judulBefore, Sesudah: judulNow })
    if (b.deskripsi !== p.deskripsi) rows.push({ ...base, Jenis: 'Deskripsi', Sebelum: b.deskripsi, Sesudah: p.deskripsi })
    if (p.hasilFoto && p.hasilFoto.length) rows.push({ ...base, Jenis: 'Foto', Sebelum: `${b.fotoCount} foto asli`, Sesudah: `${p.hasilFoto.length} foto diproses: ${p.hasilFoto.map(baseName).join(', ')}` })
  }
  return rows
}

export const CHANGE_HEADERS: (keyof ChangeRow)[] = ['SKU', 'Nama Produk', 'Jenis', 'Sebelum', 'Sesudah']
