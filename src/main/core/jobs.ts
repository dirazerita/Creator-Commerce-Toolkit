// Antrean batch: progres per item & keseluruhan, estimasi waktu, batal, laporan akhir, riwayat.
// Error satu item tidak menghentikan item lain.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { Job, JobItem, JobSummary, ModuleId } from '@shared/types'
import { friendlyError } from '@shared/errors'
import { all, get, run } from './db'

export interface RunContext {
  job: Job
  item: JobItem
  signal: AbortSignal
  progress: (p: number) => void
  log: (msg: string) => void
}

export interface ModuleRunner {
  runItem: (ctx: RunContext) => Promise<string[]>
  concurrency?: (job: Job) => number
  beforeJob?: (job: Job, log: (msg: string) => void) => Promise<void>
  afterJob?: (job: Job, log: (msg: string) => void) => Promise<void>
}

const runners = new Map<ModuleId, ModuleRunner>()
const active = new Map<string, Job>()
const queue: string[] = []
const jobControllers = new Map<string, AbortController>()
const itemControllers = new Map<string, AbortController>()
const listeners = new Set<(job: Job) => void>()
let running = false
let lastEmit = new Map<string, number>()

export function registerRunner(module: ModuleId, runner: ModuleRunner): void {
  runners.set(module, runner)
}

export function onJobUpdate(fn: (job: Job) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit(job: Job, force = false): void {
  const now = Date.now()
  const last = lastEmit.get(job.id) ?? 0
  if (!force && now - last < 200) return
  lastEmit.set(job.id, now)
  recompute(job)
  const snapshot = structuredClone(job)
  for (const fn of listeners) {
    try {
      fn(snapshot)
    } catch {
      /* abaikan */
    }
  }
}

function recompute(job: Job): void {
  const total = job.items.length || 1
  const sum = job.items.reduce((a, i) => a + (i.status === 'menunggu' || i.status === 'proses' ? i.progress : 1), 0)
  job.progress = Math.min(1, sum / total)
  if (job.status === 'proses' && job.startedAt && job.progress > 0.01) {
    const elapsed = (Date.now() - job.startedAt) / 1000
    job.etaSeconds = Math.max(0, Math.round((elapsed / job.progress) * (1 - job.progress)))
  } else if (job.status !== 'proses') {
    job.etaSeconds = undefined
  }
}

function addLog(job: Job, msg: string): void {
  const time = new Date().toLocaleTimeString('id-ID', { hour12: false })
  job.log.push(`[${time}] ${msg}`)
  if (job.log.length > 3000) job.log.splice(0, job.log.length - 3000)
}

function persist(job: Job): void {
  const units = job.units ?? 0
  run(
    `INSERT INTO jobs(id, module, name, status, units, data, created_at, finished_at) VALUES(?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, units=excluded.units, data=excluded.data, finished_at=excluded.finished_at`,
    [job.id, job.module, job.name, job.status, units, JSON.stringify(job), job.createdAt, job.finishedAt ?? null]
  )
}

export interface NewJob {
  module: ModuleId
  name: string
  outputDir: string
  options: unknown
  items: { label: string; payload: unknown }[]
}

export function createJob(input: NewJob): Job {
  if (!runners.has(input.module)) throw new Error(`Modul ${input.module} belum siap`)
  if (input.items.length === 0) throw new Error('Tidak ada item untuk diproses.')
  const job: Job = {
    id: randomUUID(),
    module: input.module,
    name: input.name,
    status: 'menunggu',
    items: input.items.map((i) => ({ id: randomUUID(), label: i.label, status: 'menunggu', progress: 0, outputs: [], payload: i.payload })),
    createdAt: Date.now(),
    outputDir: input.outputDir,
    options: input.options,
    log: [],
    progress: 0,
    units: 0
  }
  addLog(job, `Pekerjaan dibuat: ${job.items.length} item.`)
  active.set(job.id, job)
  queue.push(job.id)
  persist(job)
  emit(job, true)
  void pump()
  return job
}

async function pump(): Promise<void> {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const id = queue.shift()!
      const job = active.get(id)
      if (!job || job.status === 'dibatalkan') continue
      await runJob(job)
    }
  } finally {
    running = false
  }
}

async function runJob(job: Job): Promise<void> {
  const runner = runners.get(job.module)!
  const ctrl = new AbortController()
  jobControllers.set(job.id, ctrl)
  job.status = 'proses'
  job.startedAt = Date.now()
  addLog(job, 'Mulai memproses.')
  emit(job, true)
  const log = (m: string) => {
    addLog(job, m)
    emit(job)
  }
  try {
    try {
      fs.mkdirSync(job.outputDir, { recursive: true })
    } catch (err) {
      throw new Error(`Folder hasil tidak bisa dibuat: ${friendlyError(err)}`)
    }
    if (runner.beforeJob) await runner.beforeJob(job, log)
    const concurrency = Math.max(1, runner.concurrency?.(job) ?? 1)
    let next = 0
    const worker = async () => {
      while (next < job.items.length) {
        const item = job.items[next++]
        if (item.status !== 'menunggu') continue
        if (ctrl.signal.aborted) {
          item.status = 'dibatalkan'
          continue
        }
        await runItem(job, item, runner, ctrl.signal)
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, job.items.length) }, worker))
    if (runner.afterJob && !ctrl.signal.aborted) await runner.afterJob(job, log)
  } catch (err) {
    addLog(job, `Pekerjaan berhenti: ${friendlyError(err)}`)
    for (const item of job.items) {
      if (item.status === 'menunggu' || item.status === 'proses') {
        item.status = 'gagal'
        item.error = friendlyError(err)
      }
    }
  } finally {
    jobControllers.delete(job.id)
    for (const item of job.items) if (item.status === 'menunggu') item.status = 'dibatalkan'
    job.status = ctrl.signal.aborted ? 'dibatalkan' : 'selesai'
    job.finishedAt = Date.now()
    const s = summarize(job)
    addLog(job, `Selesai. Berhasil ${s.ok}, gagal ${s.failed}, dibatalkan ${s.cancelled}.`)
    persist(job)
    emit(job, true)
    setTimeout(() => active.delete(job.id), 60_000)
  }
}

async function runItem(job: Job, item: JobItem, runner: ModuleRunner, jobSignal: AbortSignal): Promise<void> {
  const ctrl = new AbortController()
  const onJobAbort = () => ctrl.abort()
  jobSignal.addEventListener('abort', onJobAbort, { once: true })
  itemControllers.set(item.id, ctrl)
  item.status = 'proses'
  item.progress = 0
  item.startedAt = Date.now()
  emit(job, true)
  try {
    const outputs = await runner.runItem({
      job,
      item,
      signal: ctrl.signal,
      progress: (p) => {
        item.progress = Math.min(1, Math.max(item.progress, p))
        emit(job)
      },
      log: (m) => {
        addLog(job, `${item.label}: ${m}`)
        emit(job)
      }
    })
    if (ctrl.signal.aborted) throw new Error('dibatalkan')
    item.outputs = outputs
    item.status = 'berhasil'
    item.progress = 1
    job.units = (job.units ?? 0) + 1
    addLog(job, `${item.label}: berhasil (${outputs.length} file).`)
  } catch (err) {
    if (ctrl.signal.aborted) {
      item.status = 'dibatalkan'
      item.error = 'Dibatalkan oleh pengguna.'
      addLog(job, `${item.label}: dibatalkan.`)
    } else {
      item.status = 'gagal'
      item.error = friendlyError(err)
      addLog(job, `${item.label}: GAGAL — ${item.error}`)
      const raw = err instanceof Error ? err.message : String(err)
      if (raw && raw !== item.error) addLog(job, `  detail: ${raw.replace(/\s+/g, ' ').slice(0, 600)}`)
    }
  } finally {
    item.finishedAt = Date.now()
    jobSignal.removeEventListener('abort', onJobAbort)
    itemControllers.delete(item.id)
    emit(job, true)
  }
}

export function cancelJob(jobId: string): void {
  const job = active.get(jobId)
  if (!job) return
  const ctrl = jobControllers.get(jobId)
  if (ctrl) ctrl.abort()
  else if (job.status === 'menunggu') {
    job.status = 'dibatalkan'
    for (const i of job.items) i.status = 'dibatalkan'
    job.finishedAt = Date.now()
    addLog(job, 'Dibatalkan sebelum mulai.')
    persist(job)
    emit(job, true)
  }
}

export function cancelItem(jobId: string, itemId: string): void {
  const job = active.get(jobId)
  if (!job) return
  const item = job.items.find((i) => i.id === itemId)
  if (!item) return
  if (item.status === 'menunggu') {
    item.status = 'dibatalkan'
    item.error = 'Dibatalkan oleh pengguna.'
    addLog(job, `${item.label}: dibatalkan.`)
    emit(job, true)
  } else if (item.status === 'proses') {
    itemControllers.get(itemId)?.abort()
  }
}

export function getJob(jobId: string): Job | undefined {
  const a = active.get(jobId)
  if (a) return structuredClone(a)
  const row = get<{ data: string }>('SELECT data FROM jobs WHERE id = ?', [jobId])
  return row ? (JSON.parse(row.data) as Job) : undefined
}

export function listActiveJobs(): Job[] {
  return [...active.values()].sort((a, b) => b.createdAt - a.createdAt).map((j) => structuredClone(j))
}

export function summarize(job: Job): JobSummary {
  return {
    id: job.id,
    module: job.module,
    name: job.name,
    status: job.status,
    total: job.items.length,
    ok: job.items.filter((i) => i.status === 'berhasil').length,
    failed: job.items.filter((i) => i.status === 'gagal').length,
    cancelled: job.items.filter((i) => i.status === 'dibatalkan').length,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    outputDir: job.outputDir
  }
}

export function listHistory(limit = 50, module?: ModuleId): JobSummary[] {
  const rows = module
    ? all<{ data: string }>('SELECT data FROM jobs WHERE module = ? ORDER BY created_at DESC LIMIT ?', [module, limit])
    : all<{ data: string }>('SELECT data FROM jobs ORDER BY created_at DESC LIMIT ?', [limit])
  return rows.map((r) => {
    const job = JSON.parse(r.data) as Job
    return summarize(active.get(job.id) ?? job)
  })
}

export function deleteHistory(jobId: string): void {
  if (active.has(jobId)) return
  run('DELETE FROM jobs WHERE id = ?', [jobId])
}

export function clearHistory(): void {
  const keep = [...active.keys()]
  if (keep.length) run(`DELETE FROM jobs WHERE id NOT IN (${keep.map(() => '?').join(',')})`, keep)
  else run('DELETE FROM jobs')
}

/** Buat pekerjaan baru berisi hanya item yang gagal dari pekerjaan sebelumnya. */
export function retryFailed(jobId: string): Job {
  const job = getJob(jobId)
  if (!job) throw new Error('Pekerjaan tidak ditemukan.')
  const failed = job.items.filter((i) => i.status === 'gagal' || i.status === 'dibatalkan')
  if (failed.length === 0) throw new Error('Tidak ada item yang gagal untuk diulang.')
  return createJob({
    module: job.module,
    name: `${job.name} (ulang ${failed.length} item)`,
    outputDir: job.outputDir,
    options: job.options,
    items: failed.map((i) => ({ label: i.label, payload: i.payload }))
  })
}

export function jobStats(): { videos: number; clips: number; skus: number } {
  const rows = all<{ module: string; total: number }>('SELECT module, SUM(units) as total FROM jobs GROUP BY module')
  const by = (m: string) => Number(rows.find((r) => r.module === m)?.total ?? 0)
  return { videos: by('video'), clips: by('clipper'), skus: by('seller') }
}

/** Pekerjaan yang terputus karena aplikasi ditutup ditandai dibatalkan. */
export function markInterruptedJobs(): void {
  const rows = all<{ id: string; data: string }>("SELECT id, data FROM jobs WHERE status IN ('menunggu','proses')")
  for (const r of rows) {
    const job = JSON.parse(r.data) as Job
    job.status = 'dibatalkan'
    for (const i of job.items) {
      if (i.status === 'menunggu' || i.status === 'proses') {
        i.status = 'dibatalkan'
        i.error = 'Aplikasi ditutup saat proses berjalan.'
      }
    }
    job.finishedAt = job.finishedAt ?? Date.now()
    persist(job)
  }
}

export function jobLogText(jobId: string): string {
  const job = getJob(jobId)
  if (!job) return ''
  const s = summarize(job)
  const lines = [
    `Creator Commerce Toolkit — log pekerjaan`,
    `Nama: ${job.name}`,
    `Modul: ${job.module}`,
    `Status: ${job.status}`,
    `Dibuat: ${new Date(job.createdAt).toLocaleString('id-ID')}`,
    `Hasil: berhasil ${s.ok}, gagal ${s.failed}, dibatalkan ${s.cancelled} dari ${s.total}`,
    `Folder hasil: ${job.outputDir}`,
    `Sistem: ${process.platform} ${process.arch}, Node ${process.versions.node}, Electron ${process.versions.electron ?? '-'}`,
    '',
    '--- Item ---',
    ...job.items.map((i) => `${i.status.toUpperCase()} — ${i.label}${i.error ? ` — ${i.error}` : ''}`),
    '',
    '--- Log ---',
    ...job.log
  ]
  return lines.join('\n')
}

export function _resetJobsForTest(): void {
  active.clear()
  queue.length = 0
  lastEmit = new Map()
}

/** Tunggu pekerjaan selesai (untuk tes & smoke test). */
export function waitForJob(jobId: string, timeoutMs = 600_000): Promise<Job> {
  return new Promise((resolve, reject) => {
    const check = (job: Job) => {
      if (job.id === jobId && (job.status === 'selesai' || job.status === 'dibatalkan')) {
        off()
        clearTimeout(timer)
        resolve(job)
      }
    }
    const off = onJobUpdate(check)
    const timer = setTimeout(() => {
      off()
      reject(new Error('Waktu tunggu pekerjaan habis'))
    }, timeoutMs)
    const cur = active.get(jobId)
    if (cur) check(structuredClone(cur))
  })
}
