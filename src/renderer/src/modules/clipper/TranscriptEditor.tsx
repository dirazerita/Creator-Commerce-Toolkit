// Editor transkrip: segmen bertimestamp, klik untuk lompat, cari kata kunci, edit, gabung/pisah, tandai awal-akhir klip.
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDownToLine, ChevronDown, ChevronUp, Combine, Download, Flag, FlagTriangleRight, Pencil, Plus, Scissors, Search, X } from 'lucide-react'
import { formatClock, mergeSegments, splitSegment, type Segment } from '@shared/subtitle'
import { call } from '@/lib/api'
import { Alert, Badge, Button, Checkbox, Input, Textarea, cx, useAction } from '@/components/ui'
import { clipWarnings, newId, searchSegments } from '../../../../main/modules/clipper/shared'
import { escapeRegExp, fmtSec } from './hooks'

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>
  const parts = text.split(new RegExp(`(${escapeRegExp(query.trim())})`, 'gi'))
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-amber-200 px-0.5 text-slate-900">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        )
      )}
    </>
  )
}

/** Ganti teks segmen; waktu per kata dipertahankan bila jumlah kata sama. */
function withText(seg: Segment, text: string): Segment {
  const clean = text.replace(/\s+/g, ' ').trim()
  const tokens = clean.split(' ').filter(Boolean)
  if (seg.words && seg.words.length === tokens.length) return { ...seg, text: clean, words: seg.words.map((w, i) => ({ ...w, text: tokens[i] })) }
  return { ...seg, text: clean, words: undefined }
}

interface RowProps {
  seg: Segment
  index: number
  active: boolean
  inRange: boolean
  isStart: boolean
  isEnd: boolean
  isMatch: boolean
  isCurrentMatch: boolean
  query: string
  editing: boolean
  isLast: boolean
  onSeek: (t: number) => void
  onEdit: (id: string | null) => void
  onSave: (seg: Segment, text: string, splitAt?: number) => void
  onMerge: (index: number) => void
  onMark: (kind: 'start' | 'end', id: string) => void
}

const Row = memo(function Row(p: RowProps) {
  const [draft, setDraft] = useState(p.seg.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (p.editing) {
      setDraft(p.seg.text)
      requestAnimationFrame(() => ref.current?.focus())
    }
  }, [p.editing, p.seg.text])
  const splitAtCaret = () => {
    const caret = ref.current?.selectionStart ?? 0
    const before = draft.slice(0, caret).trim()
    const idx = before ? before.split(/\s+/).length : 0
    p.onSave(p.seg, draft, idx)
  }
  return (
    <div
      data-seg={p.seg.id}
      className={cx(
        'group flex gap-3 rounded-lg border px-3 py-2 transition-colors',
        p.active ? 'border-brand-300 bg-brand-50/60' : p.inRange ? 'border-violet-200 bg-violet-50/50' : 'border-transparent hover:bg-slate-50',
        p.isCurrentMatch && 'ring-2 ring-amber-300'
      )}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '56px' }}
    >
      <button type="button" className="shrink-0 pt-0.5 font-mono text-[11px] font-semibold text-brand-700 hover:underline" onClick={() => p.onSeek(p.seg.start)} title="Lompat ke waktu ini">
        {formatClock(p.seg.start)}
      </button>
      <div className="min-w-0 flex-1">
        {p.editing ? (
          <div className="space-y-2">
            <Textarea
              ref={ref}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  p.onSave(p.seg, draft)
                } else if (e.key === 'Escape') p.onEdit(null)
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="primary" onClick={() => p.onSave(p.seg, draft)}>
                Simpan
              </Button>
              <Button size="sm" icon={<Scissors className="h-3.5 w-3.5" />} onClick={splitAtCaret} title="Letakkan kursor di awal kata yang menjadi segmen baru">
                Pisah di kursor
              </Button>
              <Button size="sm" variant="ghost" onClick={() => p.onEdit(null)}>
                Batal
              </Button>
              <span className="self-center text-[11px] text-slate-400">Enter = simpan · Esc = batal</span>
            </div>
          </div>
        ) : (
          <p className="cursor-pointer text-sm leading-relaxed text-slate-700" onClick={() => p.onSeek(p.seg.start)} onDoubleClick={() => p.onEdit(p.seg.id)}>
            {p.isStart && <Badge tone="violet" className="mr-1.5">Awal klip</Badge>}
            {p.isEnd && <Badge tone="violet" className="mr-1.5">Akhir klip</Badge>}
            <Highlight text={p.seg.text} query={p.isMatch ? p.query : ''} />
          </p>
        )}
      </div>
      {!p.editing && (
        <div className="flex shrink-0 items-start gap-0.5 opacity-40 transition-opacity group-hover:opacity-100">
          <IconBtn title="Tandai sebagai awal klip" onClick={() => p.onMark('start', p.seg.id)} active={p.isStart}>
            <Flag className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn title="Tandai sebagai akhir klip" onClick={() => p.onMark('end', p.seg.id)} active={p.isEnd}>
            <FlagTriangleRight className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn title="Edit teks" onClick={() => p.onEdit(p.seg.id)}>
            <Pencil className="h-3.5 w-3.5" />
          </IconBtn>
          {!p.isLast && (
            <IconBtn title="Gabung dengan segmen berikutnya" onClick={() => p.onMerge(p.index)}>
              <Combine className="h-3.5 w-3.5" />
            </IconBtn>
          )}
        </div>
      )}
    </div>
  )
})

function IconBtn({ children, title, onClick, active }: { children: ReactNode; title: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" title={title} onClick={onClick} className={cx('rounded p-1 hover:bg-slate-200', active ? 'bg-violet-100 text-violet-700' : 'text-slate-500')}>
      {children}
    </button>
  )
}

export function TranscriptEditor({
  projectId,
  projectName,
  segments,
  onChange,
  currentTime,
  onSeek,
  onCreateClip,
  sourceDuration
}: {
  projectId: string
  projectName: string
  segments: Segment[]
  onChange: (segs: Segment[]) => void
  currentTime: number
  onSeek: (t: number) => void
  onCreateClip: (start: number, end: number) => void
  sourceDuration: number
}) {
  const act = useAction()
  const [query, setQuery] = useState('')
  const [matchPos, setMatchPos] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [markStart, setMarkStart] = useState<string | null>(null)
  const [markEnd, setMarkEnd] = useState<string | null>(null)
  const [follow, setFollow] = useState(true)
  const listRef = useRef<HTMLDivElement>(null)

  const matches = useMemo(() => searchSegments(segments, query), [segments, query])
  const matchSet = useMemo(() => new Set(matches), [matches])
  const currentMatch = matches.length ? matches[Math.min(matchPos, matches.length - 1)] : -1
  const activeIndex = useMemo(() => {
    let lo = 0
    let hi = segments.length - 1
    let found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (segments[mid].start <= currentTime + 0.05) {
        found = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return found >= 0 && currentTime <= segments[found].end + 0.3 ? found : -1
  }, [segments, currentTime])

  const startIdx = markStart ? segments.findIndex((s) => s.id === markStart) : -1
  const endIdx = markEnd ? segments.findIndex((s) => s.id === markEnd) : -1
  const lo = startIdx >= 0 && endIdx >= 0 ? Math.min(startIdx, endIdx) : startIdx >= 0 ? startIdx : endIdx
  const hi = startIdx >= 0 && endIdx >= 0 ? Math.max(startIdx, endIdx) : lo
  const selStart = lo >= 0 ? segments[lo].start : 0
  const selEnd = hi >= 0 ? segments[hi].end : 0
  const warnings = lo >= 0 ? clipWarnings({ start: selStart, end: selEnd }, sourceDuration) : []

  const scrollTo = (idx: number) => {
    const id = segments[idx]?.id
    if (!id) return
    listRef.current?.querySelector(`[data-seg="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  useEffect(() => {
    if (follow && activeIndex >= 0 && !editing) scrollTo(activeIndex)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, follow])

  useEffect(() => {
    setMatchPos(0)
  }, [query])

  useEffect(() => {
    if (currentMatch >= 0) {
      setFollow(false)
      scrollTo(currentMatch)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatch])

  const save = (seg: Segment, text: string, splitAt?: number) => {
    const idx = segments.findIndex((s) => s.id === seg.id)
    if (idx < 0) return
    const updated = withText(seg, text)
    const next = [...segments]
    if (splitAt !== undefined) {
      const parts = splitSegment(updated, splitAt, newId('s'))
      if (!parts) {
        void act(async () => {
          throw new Error('Letakkan kursor di antara dua kata untuk memisah segmen.')
        })
        return
      }
      next.splice(idx, 1, parts[0], parts[1])
    } else if (!updated.text) {
      next.splice(idx, 1)
    } else next[idx] = updated
    onChange(next)
    setEditing(null)
  }

  const merge = (index: number) => {
    if (index < 0 || index >= segments.length - 1) return
    const next = [...segments]
    next.splice(index, 2, mergeSegments(segments[index], segments[index + 1]))
    onChange(next)
  }

  const mark = (kind: 'start' | 'end', id: string) => {
    if (kind === 'start') setMarkStart((cur) => (cur === id ? null : id))
    else setMarkEnd((cur) => (cur === id ? null : id))
  }

  // Callback stabil agar baris yang tidak berubah tidak dirender ulang saat video diputar.
  const fns = useRef({ save, merge, mark, onSeek })
  fns.current = { save, merge, mark, onSeek }
  const stableSave = useCallback((seg: Segment, text: string, splitAt?: number) => fns.current.save(seg, text, splitAt), [])
  const stableMerge = useCallback((i: number) => fns.current.merge(i), [])
  const stableMark = useCallback((k: 'start' | 'end', id: string) => fns.current.mark(k, id), [])
  const stableSeek = useCallback((t: number) => fns.current.onSeek(t), [])

  const exportAs = async (format: 'txt' | 'srt') => {
    const target = await call<string | null>('dialog:saveFile', {
      title: format === 'srt' ? 'Simpan transkrip SRT' : 'Simpan transkrip TXT',
      defaultPath: `${projectName || 'transkrip'}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }]
    })
    if (!target) return
    await act(() => call('clipper:exportTranscript', projectId, format, target, segments), `Transkrip ${format.toUpperCase()} disimpan.`)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            className="pl-8"
            placeholder="Cari kata kunci di transkrip…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) setMatchPos((p) => (e.shiftKey ? (p - 1 + matches.length) % matches.length : (p + 1) % matches.length))
            }}
          />
        </div>
        {query.trim() && (
          <div className="flex items-center gap-1 text-xs text-slate-500">
            <span>{matches.length ? `${Math.min(matchPos, matches.length - 1) + 1}/${matches.length}` : '0 hasil'}</span>
            <Button size="sm" variant="ghost" disabled={!matches.length} onClick={() => setMatchPos((p) => (p - 1 + matches.length) % matches.length)}>
              <ChevronUp className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" disabled={!matches.length} onClick={() => setMatchPos((p) => (p + 1) % matches.length)}>
              <ChevronDown className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setQuery('')}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <Checkbox checked={follow} onChange={setFollow} label={<span className="text-xs">Ikuti video</span>} />
        <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => exportAs('txt')}>
          TXT
        </Button>
        <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => exportAs('srt')}>
          SRT
        </Button>
      </div>

      {lo >= 0 && (
        <div className="mb-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-violet-900">Pilihan klip:</span>
            <span className="font-mono text-xs text-violet-800">
              {formatClock(selStart)} – {formatClock(selEnd)} ({fmtSec(selEnd - selStart)}, {hi - lo + 1} segmen)
            </span>
            {startIdx < 0 && <span className="text-xs text-violet-700">Tandai juga segmen awal (ikon bendera pertama).</span>}
            {startIdx >= 0 && endIdx < 0 && <span className="text-xs text-violet-700">Tandai juga segmen akhir (ikon bendera kedua), atau buat klip dari satu segmen ini.</span>}
            <div className="ml-auto flex gap-1.5">
              <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} disabled={selEnd - selStart <= 0.2} onClick={() => {
                onCreateClip(selStart, selEnd)
                setMarkStart(null)
                setMarkEnd(null)
              }}>
                Buat klip
              </Button>
              <Button size="sm" variant="ghost" onClick={() => {
                setMarkStart(null)
                setMarkEnd(null)
              }}>
                Hapus tanda
              </Button>
            </div>
          </div>
          {warnings.map((w, i) => (
            <p key={i} className={cx('mt-1 text-xs', w.tone === 'error' ? 'text-rose-700' : w.tone === 'warning' ? 'text-amber-700' : 'text-slate-600')}>
              {w.message}
            </p>
          ))}
        </div>
      )}

      {!segments.length ? (
        <Alert tone="info">Transkrip kosong.</Alert>
      ) : (
        <div ref={listRef} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1" onWheel={() => setFollow(false)}>
          {segments.map((seg, i) => (
            <Row
              key={seg.id}
              seg={seg}
              index={i}
              active={i === activeIndex}
              inRange={lo >= 0 && i >= lo && i <= hi}
              isStart={seg.id === markStart}
              isEnd={seg.id === markEnd}
              isMatch={matchSet.has(i)}
              isCurrentMatch={i === currentMatch}
              query={matchSet.has(i) ? query : ''}
              editing={editing === seg.id}
              isLast={i === segments.length - 1}
              onSeek={stableSeek}
              onEdit={setEditing}
              onSave={stableSave}
              onMerge={stableMerge}
              onMark={stableMark}
            />
          ))}
        </div>
      )}
      <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
        <ArrowDownToLine className="h-3 w-3" /> Klik teks untuk lompat ke waktunya · klik dua kali untuk mengedit · tandai bendera awal & akhir untuk membuat klip.
      </p>
    </div>
  )
}
