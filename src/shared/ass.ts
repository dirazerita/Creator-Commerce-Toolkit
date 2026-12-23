// Pembuat file ASS (Advanced SubStation Alpha) untuk overlay teks hook dan subtitle yang di-burn oleh FFmpeg/libass.
import { chunkWords, type Segment, type Word } from './subtitle'

export type TextPosition = 'atas' | 'tengah' | 'bawah'
export type TextBackground = 'tanpa' | 'kotak' | 'garis'

export interface TextStyle {
  /** Ukuran huruf relatif terhadap lebar 1080 px. */
  fontSize: number
  color: string // #RRGGBB
  background: TextBackground
  bgColor: string
  bgOpacity: number // 0..1
  /** Posisi vertikal pusat teks dalam persen tinggi video (0-100). */
  yPercent: number
  bold: boolean
  font: string
  highlightColor?: string
  uppercase?: boolean
}

export const DEFAULT_HOOK_STYLE: TextStyle = {
  fontSize: 64,
  color: '#FFFFFF',
  background: 'kotak',
  bgColor: '#E11D48',
  bgOpacity: 0.92,
  yPercent: 20,
  bold: true,
  font: 'Inter',
  uppercase: false
}

export const DEFAULT_SUB_STYLE: TextStyle = {
  fontSize: 58,
  color: '#FFFFFF',
  background: 'garis',
  bgColor: '#000000',
  bgOpacity: 0.85,
  yPercent: 66,
  bold: true,
  font: 'Inter',
  highlightColor: '#FACC15',
  uppercase: false
}

export const DEFAULT_ACCOUNT_STYLE: TextStyle = {
  fontSize: 36,
  color: '#FFFFFF',
  background: 'garis',
  bgColor: '#000000',
  bgOpacity: 0.7,
  yPercent: 74,
  bold: true,
  font: 'Inter'
}

export function positionToPercent(pos: TextPosition, kind: 'hook' | 'sub' = 'hook'): number {
  if (pos === 'atas') return kind === 'hook' ? 18 : 22
  if (pos === 'tengah') return 50
  return kind === 'hook' ? 70 : 68
}

/** Warna #RRGGBB + opasitas -> &HAABBGGRR milik ASS. */
export function assColor(hex: string, opacity = 1): string {
  const h = hex.replace('#', '').padEnd(6, '0').slice(0, 6)
  const r = h.slice(0, 2)
  const g = h.slice(2, 4)
  const b = h.slice(4, 6)
  const a = Math.round((1 - Math.min(1, Math.max(0, opacity))) * 255)
    .toString(16)
    .padStart(2, '0')
  return `&H${a}${b}${g}${r}`.toUpperCase()
}

export function assTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor((cs % 360000) / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  const p = (n: number) => String(n).padStart(2, '0')
  return `${h}:${p(m)}:${p(s)}.${p(c)}`
}

export function escapeAss(text: string): string {
  return text.replace(/\\/g, '\u29F5').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r?\n/g, '\\N')
}

interface StyleLine {
  name: string
  style: TextStyle
}

function styleLine({ name, style }: StyleLine, width: number): string {
  const scale = width / 1080
  const size = Math.round(style.fontSize * scale)
  const primary = assColor(style.color)
  const bg = assColor(style.bgColor, style.bgOpacity)
  let borderStyle = 1
  let outline = 0
  let shadow = 0
  if (style.background === 'kotak') {
    borderStyle = 3
    outline = Math.max(4, Math.round(size * 0.22))
  } else if (style.background === 'garis') {
    borderStyle = 1
    outline = Math.max(2, Math.round(size * 0.08))
    shadow = Math.max(1, Math.round(size * 0.04))
  }
  const margin = Math.round(width * 0.08)
  // Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut,
  // ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  return `Style: ${name},${style.font},${size},${primary},${primary},${bg},${bg},${style.bold ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},5,${margin},${margin},0,1`
}

export interface AssEvent {
  start: number
  end: number
  style: string
  text: string // sudah di-escape & boleh berisi tag
}

export interface AssDoc {
  width: number
  height: number
  styles: StyleLine[]
  events: AssEvent[]
}

export function buildAss(doc: AssDoc): string {
  const header = [
    '[Script Info]',
    '; Dibuat oleh Creator Commerce Toolkit',
    'ScriptType: v4.00+',
    `PlayResX: ${doc.width}`,
    `PlayResY: ${doc.height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...doc.styles.map((s) => styleLine(s, doc.width)),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ]
  const events = doc.events
    .filter((e) => e.end > e.start)
    .map((e) => `Dialogue: 0,${assTime(e.start)},${assTime(e.end)},${e.style},,0,0,0,,${e.text}`)
  return [...header, ...events, ''].join('\n')
}

function posTag(style: TextStyle, width: number, height: number): string {
  const y = Math.round((Math.min(95, Math.max(5, style.yPercent)) / 100) * height)
  return `{\\an5\\pos(${Math.round(width / 2)},${y})}`
}

function applyCase(text: string, style: TextStyle): string {
  return style.uppercase ? text.toLocaleUpperCase('id-ID') : text
}

export interface OverlayText {
  text: string
  style: TextStyle
  start?: number
  end?: number
}

export interface SubtitleBurn {
  mode: 'kalimat' | 'kata'
  style: TextStyle
  /** Untuk mode kalimat: segmen. Untuk mode kata: kata-kata dengan waktu. */
  segments?: Segment[]
  words?: Word[]
}

/**
 * Bangun satu dokumen ASS berisi overlay teks (hook, nama akun) dan subtitle.
 */
export function buildOverlayAss(opts: {
  width: number
  height: number
  duration: number
  overlays: OverlayText[]
  subtitle?: SubtitleBurn
}): string {
  const { width, height, duration } = opts
  const styles: StyleLine[] = []
  const events: AssEvent[] = []
  opts.overlays.forEach((o, i) => {
    if (!o.text.trim()) return
    const name = `Teks${i + 1}`
    styles.push({ name, style: o.style })
    events.push({
      start: o.start ?? 0,
      end: o.end ?? duration,
      style: name,
      text: posTag(o.style, width, height) + escapeAss(applyCase(o.text, o.style))
    })
  })
  const sub = opts.subtitle
  if (sub) {
    styles.push({ name: 'Subtitle', style: sub.style })
    const tag = posTag(sub.style, width, height)
    if (sub.mode === 'kalimat') {
      for (const seg of sub.segments ?? []) {
        if (!seg.text.trim()) continue
        events.push({ start: seg.start, end: seg.end, style: 'Subtitle', text: tag + escapeAss(applyCase(seg.text.trim(), sub.style)) })
      }
    } else {
      const words = sub.words ?? []
      const hl = assColor(sub.style.highlightColor ?? '#FACC15')
      const base = assColor(sub.style.color)
      for (const chunk of chunkWords(words)) {
        for (let i = 0; i < chunk.length; i++) {
          const start = i === 0 ? chunk[0].start : chunk[i].start
          const end = i < chunk.length - 1 ? chunk[i + 1].start : chunk[i].end
          const text = chunk
            .map((w, j) => {
              const t = escapeAss(applyCase(w.text, sub.style))
              return j === i ? `{\\1c${hl}\\fscx108\\fscy108}${t}{\\1c${base}\\fscx100\\fscy100}` : t
            })
            .join(' ')
          events.push({ start, end: Math.max(end, start + 0.05), style: 'Subtitle', text: tag + text })
        }
      }
    }
  }
  return buildAss({ width, height, styles, events })
}
