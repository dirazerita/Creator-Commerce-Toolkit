// Baca/tulis Excel & CSV dengan SheetJS. Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { UserError } from '@shared/errors'

export interface SheetData {
  headers: string[]
  rows: Record<string, string>[]
  sheetName: string
}

/** Baca sheet pertama (atau sheet bernama) menjadi baris objek berkunci header. Semua nilai menjadi teks. */
export function readSheet(filePath: string, sheetName?: string): SheetData {
  if (!fs.existsSync(filePath)) throw new UserError('File tidak ditemukan.')
  const ext = path.extname(filePath).toLowerCase()
  if (!['.csv', '.xlsx', '.xls', '.tsv', '.txt'].includes(ext)) throw new UserError('Format file harus CSV atau Excel (.xlsx/.xls).')
  let wb: XLSX.WorkBook
  try {
    const buf = fs.readFileSync(filePath)
    if (ext === '.csv' || ext === '.tsv' || ext === '.txt') {
      let text = buf.toString('utf8').replace(/^\uFEFF/, '')
      // Deteksi pemisah ; yang umum di Excel versi Indonesia.
      const first = text.split(/\r?\n/)[0] ?? ''
      const semi = (first.match(/;/g) ?? []).length
      const comma = (first.match(/,/g) ?? []).length
      const tab = (first.match(/\t/g) ?? []).length
      const FS = tab > semi && tab > comma ? '\t' : semi > comma ? ';' : ','
      wb = XLSX.read(text, { type: 'string', FS, raw: true })
      text = ''
    } else {
      wb = XLSX.read(buf, { type: 'buffer', cellDates: false })
    }
  } catch {
    throw new UserError('File tidak bisa dibaca. Pastikan bukan file rusak dan tidak sedang dibuka di aplikasi lain.')
  }
  const name = sheetName && wb.SheetNames.includes(sheetName) ? sheetName : wb.SheetNames[0]
  const ws = wb.Sheets[name]
  if (!ws) throw new UserError('Sheet kosong.')
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '', blankrows: false })
  const headerRowIndex = matrix.findIndex((r) => Array.isArray(r) && r.filter((c) => String(c ?? '').trim() !== '').length >= 1)
  if (headerRowIndex === -1) throw new UserError('File tidak berisi data.')
  const rawHeaders = (matrix[headerRowIndex] as unknown[]).map((h) => String(h ?? '').trim())
  const headers: string[] = []
  const seen = new Map<string, number>()
  rawHeaders.forEach((h, i) => {
    const base = h || `Kolom ${i + 1}`
    const n = seen.get(base.toLowerCase()) ?? 0
    seen.set(base.toLowerCase(), n + 1)
    headers.push(n ? `${base} (${n + 1})` : base)
  })
  const rows: Record<string, string>[] = []
  for (const r of matrix.slice(headerRowIndex + 1)) {
    const arr = r as unknown[]
    if (!arr.some((c) => String(c ?? '').trim() !== '')) continue
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => {
      obj[h] = String(arr[i] ?? '').trim()
    })
    rows.push(obj)
  }
  return { headers, rows, sheetName: name }
}

export function listSheetNames(filePath: string): string[] {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt') return ['CSV']
  const wb = XLSX.read(fs.readFileSync(filePath), { type: 'buffer', bookSheets: true })
  return wb.SheetNames
}

/** Tulis baris ke CSV (UTF-8 BOM agar terbaca benar di Excel) atau XLSX, sesuai ekstensi. */
export function writeSheet(filePath: string, headers: string[], rows: Record<string, unknown>[], sheetName = 'Data'): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const ext = path.extname(filePath).toLowerCase()
  const aoa: unknown[][] = [headers, ...rows.map((r) => headers.map((h) => (r[h] === undefined || r[h] === null ? '' : r[h])))]
  if (ext === '.csv') {
    const esc = (v: unknown) => {
      const s = String(v ?? '')
      return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const text = aoa.map((r) => r.map(esc).join(',')).join('\r\n')
    fs.writeFileSync(filePath, `\uFEFF${text}\r\n`, 'utf8')
    return filePath
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = headers.map((h) => ({ wch: Math.min(60, Math.max(10, h.length + 2, ...rows.slice(0, 200).map((r) => String(r[h] ?? '').length + 1))) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31))
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  fs.writeFileSync(filePath, buf)
  return filePath
}

/** Tebak kolom dari nama header (tanpa membedakan huruf besar/kecil, spasi, simbol). */
export function guessColumn(headers: string[], candidates: string[]): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const hs = headers.map((h) => ({ h, n: norm(h) }))
  for (const c of candidates) {
    const cn = norm(c)
    const exact = hs.find((x) => x.n === cn)
    if (exact) return exact.h
  }
  for (const c of candidates) {
    const cn = norm(c)
    if (cn.length < 3) continue
    const partial = hs.find((x) => x.n.includes(cn))
    if (partial) return partial.h
  }
  return ''
}
