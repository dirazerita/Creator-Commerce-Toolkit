// Database SQLite lokal (sql.js / WebAssembly, tanpa modul native) untuk lisensi, template, riwayat, proyek, dan pengaturan.
import fs from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'

let db: Database | null = null
let dbFile = ''
let saveTimer: NodeJS.Timeout | null = null

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
  builtin INTEGER NOT NULL DEFAULT 0, premium INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, module TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL,
  created_at INTEGER NOT NULL, finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created_at DESC);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, module TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, sku TEXT NOT NULL,
  before_price REAL, after_price REAL, note TEXT, created_at INTEGER NOT NULL
);
`

function locateWasm(): Buffer {
  const candidates: string[] = []
  try {
    candidates.push(require.resolve('sql.js/dist/sql-wasm.wasm'))
  } catch {
    /* lanjut */
  }
  candidates.push(path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'))
  for (const c of candidates) {
    try {
      return fs.readFileSync(c)
    } catch {
      /* coba berikutnya */
    }
  }
  throw new Error('File sql-wasm.wasm tidak ditemukan')
}

export async function openDb(file: string): Promise<void> {
  const wasm = locateWasm()
  const SQL = await initSqlJs({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer })
  dbFile = file
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.existsSync(file)) {
    try {
      db = new SQL.Database(fs.readFileSync(file))
    } catch {
      // File database rusak: simpan cadangan lalu buat baru.
      fs.copyFileSync(file, `${file}.rusak-${Date.now()}`)
      db = new SQL.Database()
    }
  } else {
    db = new SQL.Database()
  }
  db.exec(SCHEMA)
  saveNow()
}

function getDb(): Database {
  if (!db) throw new Error('Database belum dibuka')
  return db
}

export function saveNow(): void {
  if (!db || !dbFile) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const data = db.export()
  const tmp = `${dbFile}.tmp`
  fs.writeFileSync(tmp, Buffer.from(data))
  fs.renameSync(tmp, dbFile)
}

export function scheduleSave(): void {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    try {
      saveNow()
    } catch (err) {
      console.error('Gagal menyimpan database', err)
    }
  }, 400)
}

export function run(sql: string, params: SqlValue[] = []): void {
  getDb().run(sql, params)
  scheduleSave()
}

export function all<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
  const stmt = getDb().prepare(sql)
  try {
    stmt.bind(params)
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as T)
    return rows
  } finally {
    stmt.free()
  }
}

export function get<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T | undefined {
  return all<T>(sql, params)[0]
}

export function kvGet<T>(key: string, fallback: T): T {
  const row = get<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key])
  if (!row) return fallback
  try {
    return JSON.parse(row.value) as T
  } catch {
    return fallback
  }
}

export function kvSet(key: string, value: unknown): void {
  run('INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)])
}

export function kvDelete(key: string): void {
  run('DELETE FROM kv WHERE key = ?', [key])
}

// ---- Proyek (katalog seller, proyek clipper) ----
export interface ProjectRow<T = unknown> {
  id: string
  module: string
  name: string
  data: T
  createdAt: number
  updatedAt: number
}

export function saveProject<T>(p: { id: string; module: string; name: string; data: T }): ProjectRow<T> {
  const now = Date.now()
  const existing = get<{ created_at: number }>('SELECT created_at FROM projects WHERE id = ?', [p.id])
  run(
    'INSERT INTO projects(id, module, name, data, created_at, updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, data=excluded.data, updated_at=excluded.updated_at',
    [p.id, p.module, p.name, JSON.stringify(p.data), existing?.created_at ?? now, now]
  )
  return { ...p, createdAt: existing?.created_at ?? now, updatedAt: now }
}

export function listProjects(module: string): Omit<ProjectRow, 'data'>[] {
  return all<{ id: string; module: string; name: string; created_at: number; updated_at: number }>(
    'SELECT id, module, name, created_at, updated_at FROM projects WHERE module = ? ORDER BY updated_at DESC',
    [module]
  ).map((r) => ({ id: r.id, module: r.module, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at }))
}

export function loadProject<T>(id: string): ProjectRow<T> | null {
  const r = get<{ id: string; module: string; name: string; data: string; created_at: number; updated_at: number }>('SELECT * FROM projects WHERE id = ?', [id])
  if (!r) return null
  return { id: r.id, module: r.module, name: r.name, data: JSON.parse(r.data) as T, createdAt: r.created_at, updatedAt: r.updated_at }
}

export function deleteProject(id: string): void {
  run('DELETE FROM projects WHERE id = ?', [id])
}

export function closeDb(): void {
  try {
    saveNow()
  } catch {
    /* abaikan */
  }
}
