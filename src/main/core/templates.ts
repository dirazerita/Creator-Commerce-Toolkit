import { randomUUID } from 'node:crypto'
import type { Template, TemplateType } from '@shared/types'
import { BUILTIN_TEMPLATES } from '@shared/templates-builtin'
import { UserError } from '@shared/errors'
import { all, get, run } from './db'

interface Row {
  id: string
  type: string
  name: string
  content: string
  builtin: number
  premium: number
  created_at: number
  updated_at: number
}

const TYPES: TemplateType[] = ['hook', 'caption', 'judul_klip', 'judul_produk', 'deskripsi', 'hashtag']

function toTemplate(r: Row): Template {
  return {
    id: r.id,
    type: r.type as TemplateType,
    name: r.name,
    content: r.content,
    builtin: !!r.builtin,
    premium: !!r.premium,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

/** Sinkronkan template bawaan (ditambah/diperbarui, template pengguna tidak disentuh). */
export function seedBuiltinTemplates(): void {
  const now = Date.now()
  for (const t of BUILTIN_TEMPLATES) {
    run(
      `INSERT INTO templates(id, type, name, content, builtin, premium, created_at, updated_at) VALUES(?,?,?,?,1,?,?,?)
       ON CONFLICT(id) DO UPDATE SET type=excluded.type, name=excluded.name, content=excluded.content, premium=excluded.premium, builtin=1`,
      [`builtin:${t.id}`, t.type, t.name, t.content, t.premium ? 1 : 0, now, now]
    )
  }
}

export function listTemplates(type?: TemplateType): Template[] {
  const rows = type
    ? all<Row>('SELECT * FROM templates WHERE type = ? ORDER BY builtin DESC, name COLLATE NOCASE', [type])
    : all<Row>('SELECT * FROM templates ORDER BY type, builtin DESC, name COLLATE NOCASE')
  return rows.map(toTemplate)
}

export function getTemplate(id: string): Template | undefined {
  const r = get<Row>('SELECT * FROM templates WHERE id = ?', [id])
  return r ? toTemplate(r) : undefined
}

export function saveTemplate(input: { id?: string; type: TemplateType; name: string; content: string }): Template {
  if (!TYPES.includes(input.type)) throw new UserError('Jenis template tidak dikenal.')
  const name = input.name.trim()
  if (!name) throw new UserError('Nama template wajib diisi.')
  if (!input.content.trim()) throw new UserError('Isi template masih kosong.')
  const now = Date.now()
  if (input.id) {
    const existing = getTemplate(input.id)
    if (existing?.builtin) throw new UserError('Template bawaan tidak bisa diubah. Gandakan dulu lalu ubah salinannya.')
    if (existing) {
      run('UPDATE templates SET type=?, name=?, content=?, updated_at=? WHERE id=?', [input.type, name, input.content, now, input.id])
      return getTemplate(input.id)!
    }
  }
  const id = randomUUID()
  run('INSERT INTO templates(id, type, name, content, builtin, premium, created_at, updated_at) VALUES(?,?,?,?,0,0,?,?)', [id, input.type, name, input.content, now, now])
  return getTemplate(id)!
}

export function duplicateTemplate(id: string): Template {
  const t = getTemplate(id)
  if (!t) throw new UserError('Template tidak ditemukan.')
  return saveTemplate({ type: t.type, name: `${t.name} (salinan)`, content: t.content })
}

export function deleteTemplate(id: string): void {
  const t = getTemplate(id)
  if (!t) return
  if (t.builtin) throw new UserError('Template bawaan tidak bisa dihapus.')
  run('DELETE FROM templates WHERE id = ?', [id])
}

export interface TemplateExport {
  format: 'creator-commerce-toolkit/templates'
  version: 1
  exportedAt: string
  templates: { type: TemplateType; name: string; content: string }[]
}

export function exportTemplates(onlyUser = true): TemplateExport {
  const list = listTemplates().filter((t) => !onlyUser || !t.builtin)
  return {
    format: 'creator-commerce-toolkit/templates',
    version: 1,
    exportedAt: new Date().toISOString(),
    templates: list.map((t) => ({ type: t.type, name: t.name, content: t.content }))
  }
}

export function importTemplates(data: unknown): number {
  const d = data as Partial<TemplateExport>
  if (!d || d.format !== 'creator-commerce-toolkit/templates' || !Array.isArray(d.templates)) {
    throw new UserError('File template tidak valid. Pilih file .json hasil ekspor Creator Commerce Toolkit.')
  }
  let count = 0
  const existing = new Set(listTemplates().map((t) => `${t.type}|${t.name}|${t.content}`))
  for (const t of d.templates) {
    if (!t || !TYPES.includes(t.type) || typeof t.name !== 'string' || typeof t.content !== 'string') continue
    if (existing.has(`${t.type}|${t.name}|${t.content}`)) continue
    saveTemplate({ type: t.type, name: t.name, content: t.content })
    count++
  }
  return count
}
