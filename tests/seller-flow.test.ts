import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { initRuntime } from '../src/main/core/runtime'
import { openDb } from '../src/main/core/db'
import { waitForJob } from '../src/main/core/jobs'
import { readSheet, writeSheet } from '../src/main/core/sheet'
import { updateSettings } from '../src/main/core/settings'
import { createSampleCatalog, guessMapping, importCatalogFile, inspectSheet, resolvePhotos, splitPhotoCell } from '../src/main/modules/seller/catalog'
import { registerSellerRunner, startPhotoBatch, previewPhoto } from '../src/main/modules/seller/batch'
import { BUILTIN_EXPORT_TEMPLATES, validateProducts, type SellerProject } from '../src/main/modules/seller/model'
import {
  createEmptyProject,
  deleteSellerProject,
  getConfig,
  getProject,
  listPriceHistory,
  listSellerProjects,
  putProject,
  renameSellerProject,
  restoreBackup,
  restoreBackupFile,
  saveConfig
} from '../src/main/modules/seller/project'
import {
  applyBatchResult,
  applyCampaignToProject,
  bulkEdit,
  exportProjectCatalog,
  exportProjectChanges,
  exportProjectPhotos,
  importToProject,
  recheckProjectPhotos
} from '../src/main/modules/seller/service'
import { smokeSeller } from '../src/main/modules/seller/smoke'

let dir = ''

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cct-seller-flow-'))
  initRuntime({ resourcesDir: path.resolve('resources'), userDataDir: dir, isPackaged: false, appVersion: '0.0.0' })
  await openDb(path.join(dir, 'data.sqlite'))
  updateSettings({ outputDir: path.join(dir, 'hasil') })
  registerSellerRunner()
})

describe('impor katalog', () => {
  it('menebak kolom dari header Indonesia & Inggris tanpa bentrok', () => {
    const m = guessMapping(['Kode SKU', 'Product Name', 'Harga Modal', 'Harga Jual', 'Harga Promo', 'Qty', 'Weight', 'Gambar', 'Variasi', 'Category', 'Bahan'])
    expect(m).toMatchObject({ sku: 'Kode SKU', nama: 'Product Name', modal: 'Harga Modal', hargaJual: 'Harga Jual', hargaCampaign: 'Harga Promo', stok: 'Qty', berat: 'Weight', foto: 'Gambar', varian: 'Variasi', kategori: 'Category' })
    const m2 = guessMapping(['sku', 'nama', 'harga', 'hpp', 'foto produk', 'diskon (%)'])
    expect(m2).toMatchObject({ sku: 'sku', nama: 'nama', hargaJual: 'harga', modal: 'hpp', foto: 'foto produk', diskon: 'diskon (%)' })
  })

  it('memisahkan isi kolom foto & mencari foto relatif, absolut, tanpa ekstensi, dan berdasarkan SKU', async () => {
    expect(splitPhotoCell('a.jpg; b.jpg | c.jpg')).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
    expect(splitPhotoCell('a.jpg, b.jpg')).toEqual(['a.jpg', 'b.jpg'])
    const pdir = path.join(dir, 'foto-cari')
    fs.mkdirSync(pdir, { recursive: true })
    for (const n of ['ABC.jpg', 'ABC-2.JPG', 'abc_3.png', 'ABCD.jpg', 'lain.webp', 'catatan.txt']) await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).jpeg().toFile(path.join(pdir, n))
    const abs = path.join(pdir, 'lain.webp')
    const r = resolvePhotos(`ABC.jpg; ${abs}; lain; hilang.jpg; https://x.com/a.jpg; catatan.txt`, 'ABC', { photoDir: pdir })
    expect(r.foto).toEqual([path.join(pdir, 'ABC.jpg'), abs])
    expect(r.missing[0]).toBe('hilang.jpg')
    expect(r.missing[1]).toMatch(/alamat internet/)
    expect(r.missing[2]).toMatch(/bukan file foto/)
    const auto = resolvePhotos('', 'abc', { photoDir: pdir })
    expect(auto.foto.map((f) => path.basename(f))).toEqual(['ABC.jpg', 'ABC-2.JPG', 'abc_3.png'])
  })

  it('impor CSV dengan pemisah ; dan angka format Indonesia, validasi masalah', () => {
    const csv = path.join(dir, 'katalog.csv')
    fs.writeFileSync(
      csv,
      [
        'Kode;Nama Barang;HPP;Harga;Stok;Foto;Diskon;Bahan',
        'A-1;Kopi Bubuk;Rp15.000;Rp 25.000;10;;10%;Robusta',
        'A-1;Kopi Susu;12.500;20.000;5;tidakada.jpg;0,2;',
        ';Tanpa SKU;1000;;3;;;',
        'B-9;Gula Aren;7.000;1.250.000;0;;;'
      ].join('\n')
    )
    const prev = inspectSheet(csv)
    expect(prev.rowCount).toBe(4)
    expect(prev.mapping).toMatchObject({ sku: 'Kode', nama: 'Nama Barang', modal: 'HPP', hargaJual: 'Harga', foto: 'Foto', diskon: 'Diskon' })
    const imp = importCatalogFile(csv, prev.mapping)
    expect(imp.extraColumns).toEqual([{ key: 'bahan', header: 'Bahan' }])
    const [a, b, c, d] = imp.products
    expect([a.modal, a.hargaJual, a.diskon, a.extra.bahan]).toEqual([15000, 25000, 10, 'Robusta'])
    expect([b.modal, b.diskon, b.fotoMissing]).toEqual([12500, 20, ['tidakada.jpg']])
    expect(d.hargaJual).toBe(1250000)
    const v = validateProducts(imp.products)
    expect(v[a.id].some((i) => /dobel/.test(i.message))).toBe(true)
    expect(v[b.id].some((i) => i.message === 'Foto tidak ditemukan: tidakada.jpg')).toBe(true)
    expect(v[c.id].map((i) => i.message)).toEqual(expect.arrayContaining(['SKU kosong.', 'Harga jual kosong atau nol.']))
    expect(() => importCatalogFile(csv, { ...prev.mapping, sku: undefined })).toThrow(/SKU/)
  })
})

describe('proyek, edit massal, campaign, backup, batch foto, ekspor', () => {
  let project: SellerProject
  let sample: { catalogPath: string; photoDir: string }

  it('membuat contoh katalog & foto lalu mengimpornya sebagai proyek', async () => {
    sample = await createSampleCatalog(path.join(dir, 'contoh'))
    expect(fs.existsSync(sample.catalogPath)).toBe(true)
    expect(fs.readdirSync(sample.photoDir).length).toBe(7)
    const prev = inspectSheet(sample.catalogPath)
    expect(prev.rowCount).toBe(5)
    project = importToProject({ filePath: sample.catalogPath, mapping: prev.mapping, photoDir: sample.photoDir, name: 'Contoh Toko' })
    expect(project.data.products).toHaveLength(5)
    expect(Object.keys(validateProducts(project.data.products))).toHaveLength(0)
    expect(project.data.products[0].foto).toHaveLength(2)
    expect(project.data.extraColumns.map((c) => c.key)).toEqual(['bahan'])
    expect(listSellerProjects().find((p) => p.id === project.id)?.skuCount).toBe(5)
  })

  it('rename, simpan, muat, konfigurasi', () => {
    project = renameSellerProject(project.id, 'Toko Contoh')
    expect(getProject(project.id).name).toBe('Toko Contoh')
    const cfg = saveConfig({ forbiddenWords: ['termurah'], exportTemplates: [{ id: 'u1', name: 'Saya', columns: [{ field: 'sku', header: 'Kode' }] }] })
    expect(getConfig().forbiddenWords).toEqual(['termurah'])
    expect(cfg.exportTemplates).toHaveLength(1)
    const empty = createEmptyProject('Kosong')
    expect(empty.data.forbiddenWords).toEqual(['termurah'])
    deleteSellerProject(empty.id)
    expect(() => getProject(empty.id)).toThrow(/tidak ditemukan/)
  })

  it('edit massal membuat backup otomatis yang bisa dipulihkan', () => {
    const r = bulkEdit(project, { type: 'prefix', text: 'PROMO' })
    expect(r.changed).toBe(5)
    project = r.project
    expect(project.data.products[0].judul.startsWith('PROMO ')).toBe(true)
    expect(project.data.backups).toHaveLength(1)
    expect(fs.existsSync(project.data.backups[0].file)).toBe(true)
    expect(project.data.lastBackup?.products[0].judul.startsWith('PROMO')).toBe(false)
    const t = bulkEdit(project, { type: 'generateDescriptions', template: '{nama_produk}\n{manfaat}' }, [project.data.products[0].id])
    expect(t.changed).toBe(1)
    project = t.project
    const restored = restoreBackup(project, project.data.backups[1].id)
    expect(restored.data.products[0].judul.startsWith('PROMO')).toBe(false)
    expect(restored.data.backups).toHaveLength(3)
    // Pulihkan dari file backup (berisi judul PROMO + deskripsi).
    project = restoreBackupFile(restored, project.data.backups[0].file)
    expect(project.data.products[0].judul.startsWith('PROMO')).toBe(true)
  })

  it('terapkan campaign mencatat riwayat harga', () => {
    const r = applyCampaignToProject(project, { mode: 'set', diskon: 30, rounding: 100, note: 'Campaign 12.12' })
    expect(r.changed).toBe(5)
    project = r.project
    const serum = project.data.products.find((p) => p.sku === 'SRM-VITC-20')!
    expect(serum.hargaCampaign).toBe(62300)
    const hist = listPriceHistory(project.id)
    expect(hist).toHaveLength(5)
    expect(hist.find((h) => h.sku === 'SRM-VITC-20')).toMatchObject({ before: 71200, after: 62300, note: 'Campaign 12.12' })
  })

  it('pratinjau & batch foto per SKU lewat antrean, laporan foto, hasil dicatat', async () => {
    const p0 = project.data.products[0]
    const opts = { ...project.data.photo, fit: 'blur' as const, badge: { ...project.data.photo.badge, enabled: true }, frame: { ...project.data.photo.frame, enabled: true } }
    const prev = await previewPhoto(p0.foto[0], opts, 20)
    expect(fs.existsSync(prev.after)).toBe(true)
    expect(prev.width).toBe(1024)
    // Satu SKU diberi foto rusak agar tercatat gagal tanpa menghentikan SKU lain.
    const broken = path.join(dir, 'rusak.jpg')
    fs.writeFileSync(broken, 'x')
    const withBroken: SellerProject = { ...project, data: { ...project.data, products: project.data.products.map((p, i) => (i === 1 ? { ...p, foto: [...p.foto, broken] } : p)) } }
    const job = startPhotoBatch({ project: withBroken, options: opts, outputDir: path.join(dir, 'batch') })
    expect(job.items).toHaveLength(5)
    const done = await waitForJob(job.id, 120_000)
    expect(done.items.filter((i) => i.status === 'berhasil')).toHaveLength(4)
    const failed = done.items.find((i) => i.status === 'gagal')!
    expect(failed.error).toMatch(/1 dari 2 foto gagal/)
    const files = fs.readdirSync(path.join(dir, 'batch'))
    expect(files).toContain('SRM-VITC-20.jpg')
    expect(files).toContain('SRM-VITC-20-2.jpg')
    expect(files).toContain('TMB-STL-500.jpg') // foto yang berhasil tetap tersimpan
    const report = files.find((f) => f.startsWith('laporan-foto-'))!
    const rows = readSheet(path.join(dir, 'batch', report)).rows
    expect(rows.filter((r) => r.Status === 'Gagal')).toHaveLength(1)
    const applied = applyBatchResult(project, done.id)
    expect(applied.updated).toBe(4)
    project = applied.project
    expect(project.data.products[0].hasilFoto?.map((f) => path.basename(f))).toEqual(['SRM-VITC-20.jpg', 'SRM-VITC-20-2.jpg'])
    for (const f of project.data.products[0].hasilFoto!) {
      const m = await sharp(f).metadata()
      expect([m.width, m.height, m.format]).toEqual([1024, 1024, 'jpeg'])
    }
  })

  it('ekspor katalog CSV/XLSX, folder foto per SKU, laporan perubahan', () => {
    const xlsx = exportProjectCatalog(project, 'builtin:generik', path.join(dir, 'ekspor', 'katalog'))
    expect(xlsx.endsWith('.xlsx')).toBe(true)
    const back = readSheet(xlsx)
    expect(back.headers).toEqual(BUILTIN_EXPORT_TEMPLATES[1].columns.map((c) => c.header))
    expect(back.rows[0]['Nama Produk'].startsWith('PROMO')).toBe(true)
    const csv = exportProjectCatalog(project, 'u1', path.join(dir, 'ekspor', 'kode.csv'))
    expect(fs.readFileSync(csv, 'utf8').replace(/^\uFEFF/, '').split(/\r\n/)[0]).toBe('Kode')
    const ph = exportProjectPhotos(project, path.join(dir, 'ekspor', 'foto'))
    expect(ph.skus).toBe(4)
    expect(fs.existsSync(path.join(dir, 'ekspor', 'foto', 'SRM-VITC-20', 'SRM-VITC-20-2.jpg'))).toBe(true)
    const rep = exportProjectChanges(project, path.join(dir, 'ekspor', 'perubahan.xlsx'))
    const rr = readSheet(rep.file).rows
    expect(rr.some((r) => r.Jenis === 'Judul')).toBe(true)
    expect(rr.some((r) => r.Jenis === 'Foto')).toBe(true)
    expect(rr.some((r) => r.Jenis.startsWith('Riwayat harga'))).toBe(true)
  })

  it('cari ulang foto setelah folder foto diganti', () => {
    const r = recheckProjectPhotos({ ...project, data: { ...project.data, products: project.data.products.map((p) => ({ ...p, foto: [] })) } })
    expect(r.data.products[0].foto).toHaveLength(2)
  })

  it('paket Gratis: batas 20 SKU per proyek untuk batch foto & ekspor', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...project.data.products[0], id: `x${i}`, sku: `X-${i}` }))
    const big = putProject({ name: 'Besar', data: { ...project.data, products: many } })
    expect(() => startPhotoBatch({ project: big })).toThrow(/Paket Gratis dibatasi 20 SKU per proyek/)
    expect(() => exportProjectCatalog(big, 'builtin:lengkap', path.join(dir, 'x.xlsx'))).toThrow(/20 SKU/)
    expect(() => exportProjectPhotos(big, path.join(dir, 'x'))).toThrow(/20 SKU/)
  })
})

describe('smoke', () => {
  it('smokeSeller berjalan tanpa electron', async () => {
    const msg = await smokeSeller(dir)
    expect(msg).toMatch(/^Seller OK/)
    const out = path.join(dir, 'seller-smoke', 'hasil', 'UJI-001.jpg')
    fs.copyFileSync(out, path.join(os.tmpdir(), 'cct-seller-smoke-UJI-001.jpg'))
    fs.copyFileSync(path.join(dir, 'seller-smoke', 'hasil', 'UJI-001-2.jpg'), path.join(os.tmpdir(), 'cct-seller-smoke-UJI-001-2.jpg'))
  })

  it('xlsx yang ditulis writeSheet terbaca ulang', () => {
    const f = writeSheet(path.join(dir, 'x.xlsx'), ['A'], [{ A: 1 }])
    expect(readSheet(f).rows[0].A).toBe('1')
  })
})
