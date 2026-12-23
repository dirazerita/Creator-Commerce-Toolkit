import { describe, expect, it } from 'vitest'
import {
  applyBulk,
  applyCampaign,
  buildChangeReport,
  buildExportRows,
  BUILTIN_EXPORT_TEMPLATES,
  checkTitle,
  DEFAULT_COSTS,
  DEFAULT_DESC_TEMPLATE,
  effectiveDiscount,
  effectivePrice,
  findForbidden,
  generateDescription,
  generateTitle,
  makeBaseline,
  marginFor,
  parseWordList,
  summarizeIssues,
  truncateTitle,
  validateProducts,
  type Product
} from '../src/main/modules/seller/model'

function prod(over: Partial<Product> = {}): Product {
  return {
    id: over.id ?? Math.random().toString(36).slice(2),
    sku: 'SKU-1',
    nama: 'Serum Vitamin C',
    kategori: 'Perawatan Wajah',
    varian: '20ml',
    berat: '80',
    stok: 10,
    modal: 30000,
    hargaJual: 60000,
    hargaCampaign: null,
    diskon: null,
    manfaat: '- Mencerahkan',
    isiPaket: '',
    caraPakai: '- Pakai pagi',
    catatan: '',
    fotoRaw: '',
    foto: ['/x/a.jpg'],
    fotoMissing: [],
    extra: { bahan: 'Niacinamide' },
    judul: 'Serum Vitamin C',
    deskripsi: '',
    ...over
  }
}

describe('validasi katalog', () => {
  it('menandai SKU kosong, SKU dobel, harga kosong, foto tidak ditemukan', () => {
    const list = [
      prod({ id: 'a', sku: '' }),
      prod({ id: 'b', sku: 'DUP' }),
      prod({ id: 'c', sku: 'dup' }),
      prod({ id: 'd', sku: 'OK1', hargaJual: null }),
      prod({ id: 'e', sku: 'OK2', fotoMissing: ['hilang.jpg'] }),
      prod({ id: 'f', sku: 'OK3' }),
      prod({ id: 'g', sku: 'OK4', foto: [], modal: null })
    ]
    const v = validateProducts(list)
    expect(v.a.map((i) => i.message)).toContain('SKU kosong.')
    expect(v.b[0].message).toMatch(/dobel/)
    expect(v.c[0].message).toMatch(/dobel/)
    expect(v.d.some((i) => i.field === 'hargaJual' && i.level === 'error')).toBe(true)
    expect(v.e.some((i) => i.message === 'Foto tidak ditemukan: hilang.jpg')).toBe(true)
    expect(v.f).toBeUndefined()
    expect(v.g.map((i) => i.level)).toEqual(['warning', 'warning'])
    const s = summarizeIssues(v)
    expect(s.rowsWithError).toBe(5)
    expect(s.byType['SKU dobel']).toBe(2)
    expect(s.byType['Foto tidak ditemukan']).toBe(1)
  })
})

describe('judul & deskripsi', () => {
  it('membuat judul dari template dengan variabel produk dan kolom tambahan', () => {
    const p = prod({ diskon: 20 })
    const t = generateTitle(p, '{nama_produk} {varian} {bahan} Diskon {diskon} {harga} coret {harga_coret} {tidak_ada|}')
    expect(t.text).toBe('Serum Vitamin C 20ml Niacinamide Diskon 20% Rp48.000 coret Rp60.000')
    expect(t.missing).toEqual([])
    const t2 = generateTitle(p, '{nama_produk} {warna}')
    expect(t2.missing).toEqual(['warna'])
    expect(t2.text).toBe('Serum Vitamin C')
  })

  it('judul kosong jatuh ke nama produk; deskripsi mendukung variabel bersarang', () => {
    expect(generateTitle(prod(), '{warna}').text).toBe('Serum Vitamin C')
    const d = generateDescription(prod(), DEFAULT_DESC_TEMPLATE)
    expect(d.text).toContain('✨ MANFAAT\n- Mencerahkan')
    expect(d.text).toContain('- 1x Serum Vitamin C')
    expect(d.text).toContain('- Pakai pagi')
    expect(d.text).toContain('Berat: 80 gram | SKU: SKU-1')
    expect(d.text).not.toMatch(/\{/)
  })

  it('cek batas karakter per platform', () => {
    const limits = { Shopee: 20, Tokopedia: 10, Lazada: 255 }
    const c = checkTitle('Serum Vitamin C Brightening', limits, 'Shopee')
    expect(c.length).toBe(27)
    expect(c.over).toBe(true)
    expect(c.overPlatforms.sort()).toEqual(['Shopee', 'Tokopedia'])
    expect(checkTitle('Pendek', limits, 'Shopee').over).toBe(false)
    expect(truncateTitle('Serum Vitamin C Brightening Original', 20)).toBe('Serum Vitamin C')
    expect([...truncateTitle('Supercalifragilisticexpialidocious', 10)].length).toBeLessThanOrEqual(10)
  })

  it('peringatan kata terlarang dari pengguna (tidak membedakan huruf, utuh per kata)', () => {
    const words = parseWordList('termurah, 100% asli\nobat;  ')
    expect(words).toEqual(['termurah', '100% asli', 'obat'])
    expect(findForbidden('Serum TERMURAH se-Indonesia 100% Asli', words)).toEqual(['termurah', '100% asli'])
    expect(findForbidden('Kotak obat P3K', words)).toEqual(['obat'])
    expect(findForbidden('Pengobatan alami', words)).toEqual([])
  })

  it('edit massal: awalan, akhiran, ganti kata, hanya SKU terpilih', () => {
    const list = [prod({ id: 'a', judul: 'Serum A' }), prod({ id: 'b', judul: 'Serum B', deskripsi: 'Serum bagus. serum murah.' })]
    let r = applyBulk(list, { type: 'prefix', text: 'PROMO' })
    expect(r.products.map((p) => p.judul)).toEqual(['PROMO Serum A', 'PROMO Serum B'])
    expect(r.changed).toBe(2)
    r = applyBulk(r.products, { type: 'prefix', text: 'promo' })
    expect(r.changed).toBe(0)
    r = applyBulk(r.products, { type: 'suffix', text: 'Original' }, ['b'])
    expect(r.products.map((p) => p.judul)).toEqual(['PROMO Serum A', 'PROMO Serum B Original'])
    r = applyBulk(r.products, { type: 'replace', find: 'serum', replace: 'Essence', target: 'keduanya' })
    expect(r.products[1].judul).toBe('PROMO Essence B Original')
    expect(r.products[1].deskripsi).toBe('Essence bagus. Essence murah.')
    r = applyBulk(r.products, { type: 'replace', find: 'Essence', replace: 'X', target: 'deskripsi', caseSensitive: true })
    expect(r.products[1].judul).toBe('PROMO Essence B Original')
    expect(r.products[1].deskripsi).toBe('X bagus. X murah.')
    r = applyBulk(r.products, { type: 'delete' }, ['a'])
    expect(r.products.map((p) => p.id)).toEqual(['b'])
  })

  it('edit massal generator judul & biaya per SKU', () => {
    const list = [prod({ id: 'a' })]
    const r = applyBulk(list, { type: 'generateTitles', template: '{nama_produk} {varian} - {toko}' }, null, { storeName: 'Glow' })
    expect(r.products[0].judul).toBe('Serum Vitamin C 20ml - Glow')
    const c = applyBulk(r.products, { type: 'setCosts', costs: { biayaPlatformPersen: 12, subsidiOngkir: NaN } })
    expect(c.products[0].biaya).toEqual({ biayaPlatformPersen: 12 })
    expect(marginFor(c.products[0], DEFAULT_COSTS).biayaPlatform).toBe(7200)
  })
})

describe('harga & margin', () => {
  it('menghitung margin dengan diskon dan biaya global', () => {
    const m = marginFor(prod({ diskon: 20 }), DEFAULT_COSTS)
    expect(m.hargaCampaign).toBe(48000)
    expect(m.hargaCoret).toBe(60000)
    expect(m.biayaPlatform).toBe(3840)
    expect(m.marginRp).toBe(13160)
    expect(m.status).toBe('aman')
  })

  it('kasus tepi: rugi, tipis, modal kosong, harga kosong, harga campaign manual, fee 100%', () => {
    expect(marginFor(prod({ modal: 70000 }), DEFAULT_COSTS).status).toBe('negatif')
    expect(marginFor(prod({ modal: 48000 }), DEFAULT_COSTS).status).toBe('tipis')
    const noModal = marginFor(prod({ modal: null }), DEFAULT_COSTS)
    expect(noModal.status).toBe('tidak_valid')
    expect(noModal.catatan[0]).toMatch(/Modal belum diisi/)
    expect(marginFor(prod({ hargaJual: null }), DEFAULT_COSTS).status).toBe('tidak_valid')
    const manual = marginFor(prod({ hargaCampaign: 45000 }), DEFAULT_COSTS)
    expect(manual.hargaCampaign).toBe(45000)
    expect(manual.diskonPersen).toBe(25)
    const fee = marginFor(prod({ biaya: { biayaPlatformPersen: 90, marginMinPersen: 15 } }), DEFAULT_COSTS)
    expect(fee.hargaMinimum).toBe(Number.POSITIVE_INFINITY)
    expect(fee.catatan.join(' ')).toMatch(/harga minimum tidak bisa dihitung/)
    // Harga minimum memang menghasilkan margin minimum.
    const min = marginFor(prod(), DEFAULT_COSTS).hargaMinimum
    expect(marginFor(prod({ hargaJual: min }), DEFAULT_COSTS).marginPersen).toBeGreaterThanOrEqual(15)
  })

  it('harga efektif & diskon efektif', () => {
    expect(effectivePrice(prod({ diskon: 25 }))).toBe(45000)
    expect(effectiveDiscount(prod({ hargaCampaign: 54000 }))).toBeCloseTo(10)
    expect(effectivePrice(prod())).toBe(60000)
  })

  it('terapkan campaign mencatat perubahan sebelum-sesudah & reset', () => {
    const list = [prod({ id: 'a', sku: 'A', hargaJual: 59900 }), prod({ id: 'b', sku: 'B', hargaJual: null }), prod({ id: 'c', sku: 'C' })]
    const r = applyCampaign(list, { mode: 'set', diskon: 20, rounding: 1000, ids: ['a', 'b'] })
    expect(r.products[0].hargaCampaign).toBe(48000)
    expect(r.products[0].diskon).toBe(20)
    expect(r.products[1]).toBe(list[1])
    expect(r.products[2]).toBe(list[2])
    expect(r.changes).toEqual([{ productId: 'a', sku: 'A', before: 59900, after: 48000 }])
    const back = applyCampaign(r.products, { mode: 'reset' })
    expect(back.products[0].hargaCampaign).toBeNull()
    expect(back.changes).toEqual([{ productId: 'a', sku: 'A', before: 48000, after: 59900 }])
  })
})

describe('ekspor & laporan perubahan', () => {
  it('membangun baris ekspor sesuai template (urutan & nama header kustom)', () => {
    const p = prod({ diskon: 20, hasilFoto: ['/out/SKU-1.jpg', '/out/SKU-1-2.jpg'] })
    const { headers, rows } = buildExportRows([p], BUILTIN_EXPORT_TEMPLATES[1], DEFAULT_COSTS)
    expect(headers[0]).toBe('SKU')
    expect(headers).toContain('Foto Sampul')
    expect(rows[0]['Harga Promo']).toBe(48000)
    expect(rows[0]['Foto Sampul']).toBe('SKU-1.jpg; SKU-1-2.jpg')
    expect(rows[0]['Foto 2']).toBe('/out/SKU-1-2.jpg')
    expect(rows[0]['Berat (gram)']).toBe(80)
    const custom = buildExportRows([p], { id: 'x', name: 'x', columns: [{ field: 'extra:bahan', header: 'Bahan' }, { field: 'margin_rp', header: 'Untung' }, { field: 'sku', header: 'Untung' }] }, DEFAULT_COSTS)
    expect(custom.headers).toEqual(['Bahan', 'Untung', 'Untung (2)'])
    expect(custom.rows[0]).toEqual({ Bahan: 'Niacinamide', Untung: 13160, 'Untung (2)': 'SKU-1' })
    expect(() => buildExportRows([p], { id: 'y', name: 'y', columns: [] }, DEFAULT_COSTS)).toThrow()
  })

  it('laporan perubahan harga, judul, deskripsi, foto', () => {
    const p = prod({ id: 'a' })
    const baseline = makeBaseline([p])
    const changed = { ...p, judul: 'PROMO Serum', diskon: 10, deskripsi: 'Baru', hasilFoto: ['/o/SKU-1.jpg'] }
    const rows = buildChangeReport({ products: [changed], baseline })
    expect(rows.map((r) => r.Jenis)).toEqual(['Harga tayang (campaign)', 'Judul', 'Deskripsi', 'Foto'])
    expect(rows[0]).toMatchObject({ Sebelum: 60000, Sesudah: 54000 })
    expect(rows[3].Sesudah).toContain('SKU-1.jpg')
  })
})
