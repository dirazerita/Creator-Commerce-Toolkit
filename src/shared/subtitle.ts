// Struktur transkrip/subtitle dan konversi SRT. Semua waktu dalam detik.

export interface Word {
  text: string
  start: number
  end: number
}

export interface Segment {
  id: string
  start: number
  end: number
  text: string
  words?: Word[]
}

export function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const r = ms % 1000
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`
}

export function formatClock(sec: number, withMs = false): string {
  const total = Math.max(0, sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = Math.floor(total % 60)
  const p = (n: number) => String(n).padStart(2, '0')
  const base = h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`
  if (!withMs) return base
  return `${base}.${String(Math.floor((total % 1) * 10))}`
}

export function parseSrtTime(t: string): number {
  const m = t.trim().match(/(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/)
  if (!m) return NaN
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000
}

export function parseSrt(content: string): Segment[] {
  const blocks = content.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/)
  const out: Segment[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    const idx = lines.findIndex((l) => l.includes('-->'))
    if (idx === -1) continue
    const [a, b] = lines[idx].split('-->')
    const start = parseSrtTime(a)
    const end = parseSrtTime(b)
    if (Number.isNaN(start) || Number.isNaN(end)) continue
    const text = lines
      .slice(idx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .trim()
    out.push({ id: `s${out.length + 1}`, start, end, text })
  }
  return out
}

export function toSrt(segments: Segment[]): string {
  return (
    segments
      .filter((s) => s.text.trim())
      .map((s, i) => `${i + 1}\n${formatSrtTime(s.start)} --> ${formatSrtTime(s.end)}\n${s.text.trim()}`)
      .join('\n\n') + '\n'
  )
}

export function toTxt(segments: Segment[], withTime = true): string {
  return (
    segments.map((s) => (withTime ? `[${formatClock(s.start)}] ${s.text.trim()}` : s.text.trim())).join('\n') + '\n'
  )
}

/** Bagi teks menjadi kata; bila tidak ada waktu per kata, bagi waktu proporsional jumlah huruf. */
export function ensureWords(seg: Segment): Word[] {
  const tokens = seg.text.split(/\s+/).filter(Boolean)
  if (seg.words && seg.words.length > 0) {
    const same = seg.words.map((w) => w.text.trim()).join(' ') === tokens.join(' ')
    if (same) return seg.words
  }
  if (tokens.length === 0) return []
  const totalChars = tokens.reduce((a, t) => a + t.length + 1, 0)
  const dur = Math.max(0.01, seg.end - seg.start)
  let t = seg.start
  return tokens.map((text) => {
    const d = (dur * (text.length + 1)) / totalChars
    const w = { text, start: t, end: t + d }
    t += d
    return w
  })
}

/**
 * Pecah kata menjadi baris subtitle pendek (untuk video vertikal).
 */
export function chunkWords(words: Word[], maxWords = 4, maxChars = 22, maxGap = 0.8): Word[][] {
  const chunks: Word[][] = []
  let cur: Word[] = []
  let chars = 0
  for (const w of words) {
    const gap = cur.length ? w.start - cur[cur.length - 1].end : 0
    const nextChars = chars + w.text.length + (cur.length ? 1 : 0)
    const endsSentence = cur.length > 0 && /[.!?]$/.test(cur[cur.length - 1].text)
    if (cur.length && (cur.length >= maxWords || nextChars > maxChars || gap > maxGap || endsSentence)) {
      chunks.push(cur)
      cur = []
      chars = 0
    }
    cur.push(w)
    chars += w.text.length + (cur.length > 1 ? 1 : 0)
  }
  if (cur.length) chunks.push(cur)
  return chunks
}

export interface TimeRange {
  start: number
  end: number
}

/**
 * Bangun fungsi pemetaan waktu sumber -> waktu klip, bila bagian tertentu (jeda) dibuang.
 * `keep` adalah rentang sumber yang dipertahankan, berurutan.
 */
export function buildTimeMap(keep: TimeRange[]): (t: number) => number | null {
  const acc: { start: number; end: number; offset: number }[] = []
  let offset = 0
  for (const r of keep) {
    acc.push({ start: r.start, end: r.end, offset })
    offset += r.end - r.start
  }
  return (t: number) => {
    for (const r of acc) {
      if (t >= r.start - 1e-6 && t <= r.end + 1e-6) return r.offset + (Math.min(Math.max(t, r.start), r.end) - r.start)
    }
    return null
  }
}

/** Ambil segmen/kata yang berada di rentang klip dan geser ke waktu klip. */
export function sliceWords(segments: Segment[], range: TimeRange, keep?: TimeRange[]): Word[] {
  const map = keep && keep.length ? buildTimeMap(keep) : (t: number) => t - range.start
  const out: Word[] = []
  for (const seg of segments) {
    if (seg.end < range.start || seg.start > range.end) continue
    for (const w of ensureWords(seg)) {
      const mid = (w.start + w.end) / 2
      if (mid < range.start || mid > range.end) continue
      const s = map(Math.max(w.start, range.start))
      const e = map(Math.min(w.end, range.end))
      if (s === null || e === null) {
        const m = map(mid)
        if (m === null) continue
        out.push({ text: w.text, start: Math.max(0, m - 0.15), end: m + 0.15 })
        continue
      }
      out.push({ text: w.text, start: Math.max(0, s), end: Math.max(s + 0.05, e) })
    }
  }
  return out
}

/** Gabungkan dua segmen bersebelahan. */
export function mergeSegments(a: Segment, b: Segment): Segment {
  const first = a.start <= b.start ? a : b
  const second = first === a ? b : a
  return {
    id: first.id,
    start: first.start,
    end: Math.max(first.end, second.end),
    text: `${first.text.trim()} ${second.text.trim()}`.trim(),
    words: [...ensureWords(first), ...ensureWords(second)]
  }
}

/** Pisah segmen pada indeks kata (kata ke-n mulai segmen baru). */
export function splitSegment(seg: Segment, wordIndex: number, newId: string): [Segment, Segment] | null {
  const words = ensureWords(seg)
  if (wordIndex <= 0 || wordIndex >= words.length) return null
  const left = words.slice(0, wordIndex)
  const right = words.slice(wordIndex)
  return [
    { id: seg.id, start: seg.start, end: left[left.length - 1].end, text: left.map((w) => w.text).join(' '), words: left },
    { id: newId, start: right[0].start, end: seg.end, text: right.map((w) => w.text).join(' '), words: right }
  ]
}
