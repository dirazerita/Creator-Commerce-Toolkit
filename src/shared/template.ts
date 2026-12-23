import { MONTHS_ID } from './constants'

export type TemplateVars = Record<string, string | number | undefined | null>

export interface RenderResult {
  text: string
  missing: string[]
}

const VAR_RE = /\{([a-zA-Z0-9_]+)(?:\|([^{}]*))?\}/g

/**
 * Isi template dengan variabel. Format: {nama_produk} atau {nama_produk|teks cadangan}.
 * Variabel yang kosong diganti teks cadangan (atau kosong) dan dicatat di `missing`.
 */
export function renderTemplate(template: string, vars: TemplateVars): RenderResult {
  const missing = new Set<string>()
  const text = template.replace(VAR_RE, (_m, key: string, fallback?: string) => {
    const value = vars[key] ?? vars[key.toLowerCase()]
    if (value === undefined || value === null || String(value).trim() === '') {
      if (fallback === undefined) missing.add(key)
      return fallback ?? ''
    }
    return String(value)
  })
  return { text: tidyText(text), missing: [...missing] }
}

/** Rapikan spasi ganda dan baris kosong berlebih hasil variabel kosong. */
export function tidyText(text: string): string {
  return text
    .split('\n')
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function listVariables(template: string): string[] {
  const out = new Set<string>()
  for (const m of template.matchAll(VAR_RE)) out.add(m[1])
  return [...out]
}

/** Template hook: satu baris = satu hook. Baris kosong dan komentar (#) diabaikan. */
export function parseLines(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('//'))
}

/** Ambil hook ke-i dengan rotasi. */
export function rotate<T>(list: T[], index: number): T | undefined {
  if (list.length === 0) return undefined
  return list[((index % list.length) + list.length) % list.length]
}

export function formatDateId(date = new Date()): string {
  return `${date.getDate()} ${MONTHS_ID[date.getMonth()]} ${date.getFullYear()}`
}

export function formatDateCompact(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`
}

export function formatRupiah(value: number | string | undefined | null): string {
  const n = typeof value === 'string' ? parseNumber(value) : value
  if (n === undefined || n === null || Number.isNaN(n)) return ''
  const rounded = Math.round(n)
  const sign = rounded < 0 ? '-' : ''
  return `${sign}Rp${Math.abs(rounded).toLocaleString('id-ID').replace(/,/g, '.')}`
}

/**
 * Baca angka dari teks format Indonesia: "Rp89.000", "89.000", "89,5", "10%", "1.250,75".
 */
export function parseNumber(value: unknown): number {
  if (typeof value === 'number') return value
  if (value === undefined || value === null) return NaN
  let s = String(value).trim()
  if (!s) return NaN
  s = s.replace(/rp\.?/gi, '').replace(/%/g, '').replace(/\s/g, '')
  const neg = s.startsWith('-') || (s.startsWith('(') && s.endsWith(')'))
  s = s.replace(/[()\-+]/g, '')
  const hasDot = s.includes('.')
  const hasComma = s.includes(',')
  if (hasDot && hasComma) {
    // Pemisah desimal adalah yang muncul terakhir.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (hasComma) {
    const parts = s.split(',')
    s = parts.length === 2 && parts[1].length !== 3 ? parts.join('.') : parts.join('')
  } else if (hasDot) {
    const parts = s.split('.')
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) s = parts.join('')
  }
  const n = Number(s)
  return neg ? -n : n
}

export function hasDisclosure(caption: string, keywords: string[]): boolean {
  const low = caption.toLowerCase()
  return keywords.some((k) => low.includes(k.toLowerCase()))
}

/** Normalisasi hashtag: satu kata per tag, diawali #, tanpa duplikat. */
export function normalizeHashtags(input: string): string[] {
  const out: string[] = []
  for (const raw of input.split(/[\s,]+/)) {
    const t = raw.trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')
    if (!t) continue
    const tag = `#${t}`
    if (!out.some((x) => x.toLowerCase() === tag.toLowerCase())) out.push(tag)
  }
  return out
}
