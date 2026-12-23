import { formatDateCompact } from './template'

/** Hapus karakter yang tidak boleh ada di nama file Windows. */
export function sanitizeFileName(name: string, maxLen = 120): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i
  const base = reserved.test(cleaned) ? `${cleaned}_` : cleaned
  return (base || 'file').slice(0, maxLen).trim()
}

export function slugify(name: string, maxLen = 60): string {
  return (
    sanitizeFileName(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLen) || 'file'
  )
}

export interface RenameVars {
  tanggal?: string
  produk?: string
  platform?: string
  nomor?: number
  nama_asli?: string
  sku?: string
  judul?: string
}

/**
 * Pola rename, contoh: "{tanggal}_{produk}_{platform}_{nomor}".
 * Nomor diberi nol di depan (3 digit).
 */
export function applyRenamePattern(pattern: string, vars: RenameVars): string {
  const values: Record<string, string> = {
    tanggal: vars.tanggal ?? formatDateCompact(),
    produk: vars.produk ? slugify(vars.produk, 40) : 'tanpa-produk',
    platform: vars.platform ? slugify(vars.platform, 20) : '',
    nomor: String(vars.nomor ?? 1).padStart(3, '0'),
    nama_asli: vars.nama_asli ? sanitizeFileName(vars.nama_asli, 60) : '',
    sku: vars.sku ? sanitizeFileName(vars.sku, 40) : '',
    judul: vars.judul ? slugify(vars.judul, 50) : ''
  }
  const out = (pattern || '{nama_asli}').replace(/\{([a-z_]+)\}/g, (_m, k: string) => values[k] ?? '')
  return sanitizeFileName(out.replace(/[_-]{2,}/g, '_').replace(/^[_-]+|[_-]+$/g, '')) || 'hasil'
}

/** Pastikan nama unik dalam set yang sudah dipakai: nama, nama-2, nama-3 ... */
export function uniqueName(base: string, used: Set<string>): string {
  let name = base
  let i = 2
  while (used.has(name.toLowerCase())) name = `${base}-${i++}`
  used.add(name.toLowerCase())
  return name
}

/**
 * Cocokkan nama file video ke produk berdasarkan kata kunci (SKU, kode, atau nama produk).
 * Mengembalikan indeks produk dengan skor tertinggi, atau -1.
 */
export function matchByFileName(fileName: string, products: { keys: string[] }[]): number {
  const name = fileName.toLowerCase().replace(/\.[a-z0-9]+$/, '')
  const norm = name.replace(/[^a-z0-9]+/g, ' ')
  let best = -1
  let bestScore = 0
  products.forEach((p, i) => {
    let score = 0
    for (const rawKey of p.keys) {
      const key = rawKey.toLowerCase().trim()
      if (!key) continue
      const keyNorm = key.replace(/[^a-z0-9]+/g, ' ').trim()
      if (!keyNorm) continue
      if (name.includes(key) || ` ${norm} `.includes(` ${keyNorm} `)) score = Math.max(score, keyNorm.length + 10)
      else {
        const words = keyNorm.split(' ').filter((w) => w.length >= 3)
        if (words.length > 0) {
          const hit = words.filter((w) => norm.includes(w)).length
          if (hit === words.length) score = Math.max(score, hit * 3)
        }
      }
    }
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  })
  return best
}
