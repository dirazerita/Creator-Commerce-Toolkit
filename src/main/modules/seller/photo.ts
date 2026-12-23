// Pemrosesan foto produk dengan sharp: resize, crop/latar putih/blur, frame promo, badge diskon, watermark, kompres, rename SKU.
// Teks digambar dengan input teks sharp + fontfile bawaan (bukan SVG <text>, karena font SVG tidak andal di Windows).
// Tidak mengimpor electron.
import fs from 'node:fs'
import path from 'node:path'
import sharp, { type Metadata, type OverlayOptions } from 'sharp'
import { UserError } from '@shared/errors'
import { sanitizeFileName } from '@shared/filename'
import { runtime } from '../../core/runtime'
import type { Corner, PhotoOptions, PhotoPayload } from './model'

// Matikan cache file sharp agar file foto tidak terkunci di Windows setelah diproses.
sharp.cache(false)

const HEX = /^#[0-9a-fA-F]{6}$/

export function safeColor(c: string | undefined, fallback: string): string {
  if (!c) return fallback
  const v = c.startsWith('#') ? c : `#${c}`
  if (HEX.test(v)) return v.toUpperCase()
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toUpperCase()
  return fallback
}

function escapeMarkup(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const FONTS = {
  black: { file: 'Inter-Black.otf', family: 'Inter Black' },
  bold: { file: 'Inter-Bold.otf', family: 'Inter Bold' }
} as const

export function fontPath(weight: keyof typeof FONTS): string {
  const p = path.join(runtime().fontsDir, FONTS[weight].file)
  if (!fs.existsSync(p)) throw new UserError(`Font bawaan ${FONTS[weight].file} tidak ditemukan. Instal ulang aplikasi.`)
  return p
}

export interface TextImage {
  data: Buffer
  width: number
  height: number
}

async function rasterText(text: string, weight: keyof typeof FONTS, sizePx: number, color: string, align: 'left' | 'centre'): Promise<TextImage> {
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}">${escapeMarkup(text)}</span>`,
      font: `${FONTS[weight].family} ${Math.max(4, Math.round(sizePx))}`,
      fontfile: fontPath(weight),
      rgba: true,
      dpi: 72,
      align
    }
  })
    .png()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/** Gambar teks menjadi PNG transparan yang muat di kotak maxWidth × maxHeight. */
export async function renderText(text: string, o: { weight: keyof typeof FONTS; sizePx: number; color: string; maxWidth: number; maxHeight: number; align?: 'left' | 'centre' }): Promise<TextImage> {
  const clean = text.trim()
  if (!clean) throw new Error('Teks kosong')
  const color = safeColor(o.color, '#FFFFFF')
  const align = o.align ?? 'centre'
  const maxW = Math.max(1, Math.floor(o.maxWidth))
  const maxH = Math.max(1, Math.floor(o.maxHeight))
  let img = await rasterText(clean, o.weight, o.sizePx, color, align)
  if (img.width > maxW || img.height > maxH) {
    const scale = Math.min(maxW / img.width, maxH / img.height)
    img = await rasterText(clean, o.weight, o.sizePx * scale * 0.97, color, align)
    if (img.width > maxW || img.height > maxH) {
      const { data, info } = await sharp(img.data).resize({ width: maxW, height: maxH, fit: 'inside' }).png().toBuffer({ resolveWithObject: true })
      img = { data, width: info.width, height: info.height }
    }
  }
  return img
}

/** Kalikan kanal alfa dengan opasitas. */
async function withOpacity(input: Buffer, opacity: number): Promise<TextImage> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const a = Math.min(1, Math.max(0, opacity))
  if (a < 1) for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * a)
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
  return { data: png, width: info.width, height: info.height }
}

const logoCache = new Map<string, TextImage>()

async function prepareLogo(logoPath: string, width: number, opacity: number): Promise<TextImage> {
  let mtime = 0
  try {
    mtime = fs.statSync(logoPath).mtimeMs
  } catch {
    throw new UserError('File logo watermark tidak ditemukan. Pilih ulang logo toko.')
  }
  const key = `${logoPath}|${mtime}|${width}|${opacity}`
  const hit = logoCache.get(key)
  if (hit) return hit
  const resized = await sharp(await fs.promises.readFile(logoPath))
    .rotate()
    .resize({ width, height: width, fit: 'inside' })
    .png()
    .toBuffer()
  const out = await withOpacity(resized, opacity)
  if (logoCache.size > 12) logoCache.clear()
  logoCache.set(key, out)
  return out
}

interface Insets {
  top: number
  bottom: number
  left: number
  right: number
}

function place(pos: Corner | 'tengah', w: number, h: number, W: number, H: number, ins: Insets, margin: number): { left: number; top: number } {
  if (pos === 'tengah') return { left: Math.round((W - w) / 2), top: Math.round((H - h) / 2) }
  const leftSide = pos.startsWith('kiri')
  const topSide = pos.endsWith('atas')
  const left = leftSide ? ins.left + margin : W - ins.right - margin - w
  const top = topSide ? ins.top + margin : H - ins.bottom - margin - h
  return { left: Math.max(0, Math.round(left)), top: Math.max(0, Math.round(top)) }
}

export function discountLabel(d: number | null | undefined): string {
  if (d === null || d === undefined || !Number.isFinite(d) || d <= 0) return ''
  return `-${Math.round(d)}%`
}

export interface ProcessInfo {
  /** Diskon SKU dalam persen untuk badge sumber 'sku'. */
  discount?: number | null
}

export interface ProcessResult {
  output: string
  width: number
  height: number
  bytes: number
}

export function outputSize(opts: PhotoOptions): { W: number; H: number } {
  const clamp = (n: number) => Math.min(5000, Math.max(100, Math.round(Number(n) || 1024)))
  if (opts.preset !== 'custom') {
    const n = Number(opts.preset)
    return { W: n, H: n }
  }
  return { W: clamp(opts.width), H: clamp(opts.height) }
}

/** Proses satu foto ke file output sesuai opsi. */
export async function processPhoto(input: string, output: string, opts: PhotoOptions, info: ProcessInfo = {}): Promise<ProcessResult> {
  if (!fs.existsSync(input)) throw new UserError(`Foto tidak ditemukan: ${path.basename(input)}`)
  const { W, H } = outputSize(opts)
  const minSide = Math.min(W, H)
  const src = await fs.promises.readFile(input)
  const bg = safeColor(opts.background, '#FFFFFF')

  let meta: Metadata
  try {
    meta = await sharp(src).metadata()
  } catch {
    throw new UserError(`Foto rusak atau formatnya tidak didukung: ${path.basename(input)}. Gunakan JPG, PNG, atau WEBP.`)
  }
  if (!meta.width || !meta.height) throw new UserError(`Ukuran foto tidak terbaca: ${path.basename(input)}`)

  // 1) Dasar WxH sesuai mode.
  let base: Buffer
  if (opts.fit === 'crop') {
    base = await sharp(src).rotate().resize(W, H, { fit: 'cover', position: 'centre' }).flatten({ background: '#FFFFFF' }).png().toBuffer()
  } else if (opts.fit === 'blur') {
    const back = await sharp(src)
      .rotate()
      .resize(W, H, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#FFFFFF' })
      .blur(Math.max(8, Math.round(minSide / 30)))
      .modulate({ brightness: 0.92 })
      .png()
      .toBuffer()
    const fg = await sharp(src).rotate().resize(W, H, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true })
    base = await sharp(back)
      .composite([{ input: fg.data, left: Math.round((W - fg.info.width) / 2), top: Math.round((H - fg.info.height) / 2) }])
      .flatten({ background: '#FFFFFF' })
      .png()
      .toBuffer()
  } else {
    base = await sharp(src).rotate().resize(W, H, { fit: 'contain', background: bg }).flatten({ background: bg }).png().toBuffer()
  }

  // 2) Lapisan: frame promo, label, badge, watermark.
  const layers: OverlayOptions[] = []
  const ins: Insets = { top: 0, bottom: 0, left: 0, right: 0 }
  const margin = Math.round(minSide * 0.03)

  if (opts.frame.enabled) {
    const color = safeColor(opts.frame.color, '#E11D48')
    const t = Math.max(2, Math.round((minSide * Math.min(10, Math.max(0.5, Number(opts.frame.thicknessPct) || 2.5))) / 100))
    const label = (opts.frame.label ?? '').trim()
    const bh = label ? Math.round(H * 0.11) : 0
    const bannerY = opts.frame.position === 'atas' ? 0 : H - bh
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <rect x="${t / 2}" y="${t / 2}" width="${W - t}" height="${H - t}" fill="none" stroke="${color}" stroke-width="${t}"/>
      ${bh ? `<rect x="0" y="${bannerY}" width="${W}" height="${bh}" fill="${color}"/>` : ''}
    </svg>`
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 })
    ins.left = ins.right = t
    ins.top = opts.frame.position === 'atas' ? Math.max(t, bh) : t
    ins.bottom = opts.frame.position === 'bawah' ? Math.max(t, bh) : t
    if (label) {
      const txt = await renderText(label, { weight: 'black', sizePx: bh * 0.58, color: opts.frame.labelColor, maxWidth: W - 2 * t - W * 0.08, maxHeight: bh * 0.72 })
      layers.push({ input: txt.data, left: Math.round((W - txt.width) / 2), top: Math.round(bannerY + (bh - txt.height) / 2) })
    }
  }

  if (opts.badge.enabled) {
    const d = opts.badge.source === 'tetap' ? Number(opts.badge.value) : info.discount
    const label = discountLabel(d ?? null)
    if (label) {
      const color = safeColor(opts.badge.color, '#E11D48')
      const size = Math.round((minSide * Math.min(40, Math.max(10, Number(opts.badge.sizePct) || 22))) / 100)
      const round = opts.badge.shape !== 'kotak'
      const bw = round ? size : Math.round(size * 1.3)
      const bhh = round ? size : Math.round(size * 0.6)
      const svg = round
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bhh}"><circle cx="${bw / 2}" cy="${bhh / 2}" r="${bw / 2 - 1}" fill="${color}"/></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bhh}"><rect x="0" y="0" width="${bw}" height="${bhh}" rx="${Math.round(bhh * 0.22)}" fill="${color}"/></svg>`
      const pos = place(opts.badge.position, bw, bhh, W, H, ins, margin)
      layers.push({ input: Buffer.from(svg), left: pos.left, top: pos.top })
      const txt = await renderText(label, { weight: 'black', sizePx: round ? size * 0.3 : bhh * 0.5, color: opts.badge.textColor, maxWidth: bw * (round ? 0.76 : 0.84), maxHeight: bhh * (round ? 0.5 : 0.7) })
      layers.push({ input: txt.data, left: Math.round(pos.left + (bw - txt.width) / 2), top: Math.round(pos.top + (bhh - txt.height) / 2) })
    }
  }

  if (opts.watermark.enabled) {
    const wm = opts.watermark
    const pct = Math.min(60, Math.max(5, Number(wm.sizePct) || 18)) / 100
    let img: TextImage | null = null
    if (wm.mode === 'logo' && wm.logoPath) {
      img = await prepareLogo(wm.logoPath, Math.max(16, Math.round(W * pct)), wm.opacity)
    } else if (wm.mode === 'teks' && wm.text.trim()) {
      const txt = await renderText(wm.text, { weight: 'bold', sizePx: minSide * pct * 0.28, color: '#FFFFFF', maxWidth: W * 0.9, maxHeight: H * 0.2 })
      // Bayangan tipis agar teks putih tetap terbaca di latar terang.
      const shadow = await renderText(wm.text, { weight: 'bold', sizePx: minSide * pct * 0.28, color: '#000000', maxWidth: W * 0.9, maxHeight: H * 0.2 })
      const off = Math.max(1, Math.round(txt.height * 0.06))
      const canvas = await sharp({ create: { width: txt.width + off, height: txt.height + off, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([
          { input: (await withOpacity(shadow.data, 0.45)).data, left: off, top: off },
          { input: txt.data, left: 0, top: 0 }
        ])
        .png()
        .toBuffer()
      img = await withOpacity(canvas, wm.opacity)
    }
    if (img) {
      if (img.width > W || img.height > H) {
        const { data, info: i2 } = await sharp(img.data).resize({ width: W, height: H, fit: 'inside' }).png().toBuffer({ resolveWithObject: true })
        img = { data, width: i2.width, height: i2.height }
      }
      const pos = place(wm.position, img.width, img.height, W, H, ins, margin)
      layers.push({ input: img.data, left: pos.left, top: pos.top })
    }
  }

  // 3) Kompres & simpan.
  const quality = Math.min(100, Math.max(30, Math.round(Number(opts.quality) || 85)))
  let pipe = sharp(base)
  if (layers.length) pipe = pipe.composite(layers)
  const out = opts.format === 'webp' ? await pipe.webp({ quality, effort: 4 }).toBuffer() : await pipe.jpeg({ quality, mozjpeg: true, chromaSubsampling: quality >= 90 ? '4:4:4' : '4:2:0' }).toBuffer()
  fs.mkdirSync(path.dirname(output), { recursive: true })
  const tmp = `${output}.tmp-${process.pid}`
  await fs.promises.writeFile(tmp, out)
  await fs.promises.rename(tmp, output)
  return { output, width: W, height: H, bytes: out.length }
}

export interface PhotoFailure {
  sku: string
  photo: string
  error: string
}

export interface SkuResult {
  outputs: string[]
  failures: PhotoFailure[]
}

/** Nama file hasil: SKU.jpg, SKU-2.jpg … (rename) atau nama asli. */
export function outputNameFor(payload: Pick<PhotoPayload, 'sku'>, photo: string, index: number, opts: PhotoOptions): string {
  const ext = opts.format === 'webp' ? '.webp' : '.jpg'
  const sku = sanitizeFileName(payload.sku || 'tanpa-sku', 80)
  const base = opts.rename ? (index === 0 ? sku : `${sku}-${index + 1}`) : sanitizeFileName(path.parse(photo).name, 100)
  return base + ext
}

/** Proses semua foto satu SKU. Foto yang gagal dicatat dan tidak menghentikan foto lain. */
export async function processSkuPhotos(
  payload: PhotoPayload,
  opts: PhotoOptions,
  outDir: string,
  ctx: { signal?: AbortSignal; progress?: (p: number) => void; used?: Set<string> } = {}
): Promise<SkuResult> {
  const outputs: string[] = []
  const failures: PhotoFailure[] = []
  if (payload.photos.length === 0) {
    failures.push({ sku: payload.sku, photo: '-', error: 'SKU ini tidak punya foto.' })
    return { outputs, failures }
  }
  const dir = opts.folderPerSku ? path.join(outDir, sanitizeFileName(payload.sku || 'tanpa-sku', 80)) : outDir
  for (let i = 0; i < payload.photos.length; i++) {
    if (ctx.signal?.aborted) throw new Error('dibatalkan')
    const photo = payload.photos[i]
    try {
      let name = outputNameFor(payload, photo, i, opts)
      if (ctx.used) {
        const ext = path.extname(name)
        const stem = name.slice(0, -ext.length)
        let n = name
        let k = 2
        while (ctx.used.has(path.join(dir, n).toLowerCase())) n = `${stem}_${k++}${ext}`
        ctx.used.add(path.join(dir, n).toLowerCase())
        name = n
      }
      const r = await processPhoto(photo, path.join(dir, name), opts, { discount: payload.discount })
      outputs.push(r.output)
    } catch (err) {
      if (ctx.signal?.aborted) throw err
      const msg = err instanceof Error ? err.message : String(err)
      failures.push({ sku: payload.sku, photo, error: msg })
    }
    ctx.progress?.((i + 1) / payload.photos.length)
  }
  return { outputs, failures }
}

// ---------------------------------------------------------------------------
// Foto contoh (untuk contoh katalog & smoke test)
// ---------------------------------------------------------------------------

export async function makeSampleProductPhoto(
  output: string,
  o: { width: number; height: number; colors: [string, string]; shape: 'botol' | 'tabung' | 'kotak' | 'lingkaran'; label?: string }
): Promise<string> {
  const { width: W, height: H } = o
  const [c1, c2] = [safeColor(o.colors[0], '#E2E8F0'), safeColor(o.colors[1], '#334155')]
  const cx = W / 2
  const cy = H * 0.46
  const s = Math.min(W, H)
  let shape = ''
  if (o.shape === 'botol') {
    shape = `<rect x="${cx - s * 0.14}" y="${cy - s * 0.2}" width="${s * 0.28}" height="${s * 0.42}" rx="${s * 0.05}" fill="${c2}"/>
      <rect x="${cx - s * 0.05}" y="${cy - s * 0.3}" width="${s * 0.1}" height="${s * 0.11}" rx="${s * 0.02}" fill="#1F2937"/>
      <rect x="${cx - s * 0.1}" y="${cy - s * 0.05}" width="${s * 0.2}" height="${s * 0.14}" rx="${s * 0.02}" fill="#FFFFFF" opacity="0.85"/>`
  } else if (o.shape === 'tabung') {
    shape = `<rect x="${cx - s * 0.11}" y="${cy - s * 0.27}" width="${s * 0.22}" height="${s * 0.5}" rx="${s * 0.04}" fill="${c2}"/>
      <rect x="${cx - s * 0.12}" y="${cy - s * 0.3}" width="${s * 0.24}" height="${s * 0.07}" rx="${s * 0.02}" fill="#111827"/>`
  } else if (o.shape === 'kotak') {
    shape = `<rect x="${cx - s * 0.2}" y="${cy - s * 0.2}" width="${s * 0.4}" height="${s * 0.4}" rx="${s * 0.03}" fill="${c2}"/>
      <rect x="${cx - s * 0.2}" y="${cy - s * 0.2}" width="${s * 0.4}" height="${s * 0.08}" fill="#000000" opacity="0.15"/>`
  } else {
    shape = `<circle cx="${cx}" cy="${cy}" r="${s * 0.22}" fill="${c2}"/><circle cx="${cx - s * 0.07}" cy="${cy - s * 0.07}" r="${s * 0.06}" fill="#FFFFFF" opacity="0.35"/>`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="${c1}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <ellipse cx="${cx}" cy="${cy + s * 0.27}" rx="${s * 0.24}" ry="${s * 0.035}" fill="#000000" opacity="0.12"/>
    ${shape}
  </svg>`
  const layers: OverlayOptions[] = []
  if (o.label) {
    const txt = await renderText(o.label, { weight: 'bold', sizePx: s * 0.05, color: '#1F2937', maxWidth: W * 0.86, maxHeight: H * 0.16 })
    layers.push({ input: txt.data, left: Math.round((W - txt.width) / 2), top: Math.round(H * 0.8) })
  }
  let pipe = sharp(Buffer.from(svg)).flatten({ background: '#FFFFFF' })
  if (layers.length) pipe = sharp(await pipe.png().toBuffer()).composite(layers)
  const buf = await pipe.jpeg({ quality: 88 }).toBuffer()
  fs.mkdirSync(path.dirname(output), { recursive: true })
  await fs.promises.writeFile(output, buf)
  return output
}

/** Logo toko contoh: lingkaran berwarna dengan inisial (PNG transparan). */
export async function makeSampleLogo(output: string, initials = 'CC', color = '#7C3AED'): Promise<string> {
  const S = 400
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><circle cx="${S / 2}" cy="${S / 2}" r="${S / 2 - 4}" fill="${safeColor(color, '#7C3AED')}"/></svg>`
  const txt = await renderText(initials, { weight: 'black', sizePx: S * 0.38, color: '#FFFFFF', maxWidth: S * 0.7, maxHeight: S * 0.5 })
  const buf = await sharp(Buffer.from(svg))
    .composite([{ input: txt.data, left: Math.round((S - txt.width) / 2), top: Math.round((S - txt.height) / 2) }])
    .png()
    .toBuffer()
  fs.mkdirSync(path.dirname(output), { recursive: true })
  await fs.promises.writeFile(output, buf)
  return output
}
