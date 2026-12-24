import { randomUUID } from 'node:crypto'
import { getDb, dataDir } from '../db/index'
import { createTag, getResourceById, getResourceByPath, removeResource, restoreResource, type Resource } from '../db/queries'
import { get } from './library'
import { revision, savedNote } from './notes'

export class Rejected extends Error {
  constructor(code: string, readonly failedIndex?: number) { super(code) }
}
export function fail(code: string): never { throw new Rejected(code) }

export function accessible(id: string, editing: Set<string>) {
  const entry = get(getDb(), id)
  if ('error' in entry) fail('NOT_FOUND')
  if (editing.has(id)) fail('EDITOR_OPEN')
  return entry
}

export function atIndex<T>(index: number, operation: () => T): T {
  try { return operation() } catch (error) {
    throw new Rejected(error instanceof Rejected ? error.message : 'WRITE_FAILED', index)
  }
}

// SQLite cascades remove these rows with the resource. Keep the original
// values (including binary embeddings) so that restore also works offline.
const related = ['resource_content', 'resource_embeddings', 'search_resource_affinity', 'search_learning_judgments'] as const
function transfer(id: string, restoring: boolean) {
  const db = getDb()
  for (const table of related) {
    const archive = 'agent_trash_' + table
    const [source, dest] = restoring ? [archive, table] : [table, archive]
    if (!restoring) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${archive} AS SELECT * FROM ${table} WHERE 0;
        CREATE INDEX IF NOT EXISTS ${archive}_id ON ${archive}(resource_id)`)
    }
    db.prepare(`INSERT INTO ${dest} SELECT * FROM ${source} WHERE resource_id=?`).run(id)
    if (restoring) db.prepare(`DELETE FROM ${archive} WHERE resource_id=?`).run(id)
  }
}

type Snapshot = { id: string, title: string, type: string, fingerprint: string, noteRevision?: string }
type Preview = { expiresAt: number, entries: Snapshot[] }
const previews = new Map<string, Preview>()
export function clearPreviews() { previews.clear() }

function snapshot(id: string, editing: Set<string>): Snapshot {
  const item = accessible(id, editing)
  const noteRevision = item.managedNote ? savedNote(dataDir, item.path)?.revision : undefined
  if (item.managedNote && !noteRevision) fail('NOT_FOUND')
  return { id, title: item.title, type: item.type, noteRevision, fingerprint: revision(JSON.stringify([item.revision, noteRevision])) }
}

function rawTags(id: string) {
  return getDb().prepare(`SELECT t.name, rt.source, rt.assigned_at FROM resource_tags rt
    JOIN tags t ON t.id=rt.tag_id WHERE rt.resource_id=? ORDER BY t.id`).all(id)
}

function archive(item: Snapshot) {
  const db = getDb()
  const resource = db.prepare('SELECT * FROM resources WHERE id=?').get(item.id) as Resource
  const trashId = randomUUID()
  db.prepare(`INSERT INTO agent_trash
    (trash_id, resource_id, path_key, deleted_at, resource_json, tags_json, note_revision)
    VALUES (?,?,?,?,?,?,?)`).run(trashId, item.id, resource.file_path.toLowerCase(), Date.now(),
      JSON.stringify(resource), JSON.stringify(rawTags(item.id)), item.noteRevision ?? null)
  transfer(item.id, false)
  removeResource(item.id)
  return { id: item.id, trashId }
}

// The short-lived preview binds the exact ordered selection and versions.
// No wildcard, query string, file path or untrusted archive payload is accepted.
export function trash(ids: string[], confirm: string | undefined, editing: Set<string>) {
  if (new Set(ids).size !== ids.length) fail('DUPLICATE_ID')
  const now = Date.now()
  for (const [key, plan] of previews) if (plan.expiresAt <= now) previews.delete(key)
  if (!confirm) {
    const entries = ids.map((id, i) => atIndex(i, () => snapshot(id, editing)))
    const previewId = randomUUID()
    const expiresAt = now + 5 * 60 * 1000
    if (previews.size >= 32) previews.delete(previews.keys().next().value!)
    previews.set(previewId, { entries, expiresAt })
    return { previewId, expiresAt, items: entries.map(({ id, title, type }) => ({ id, title, type })) }
  }
  const plan = previews.get(confirm)
  previews.delete(confirm)
  if (!plan || plan.entries.length !== ids.length) fail('PREVIEW_REQUIRED')
  const entries = ids.map((id, i) => atIndex(i, () => {
    if (id !== plan.entries[i].id) fail('PREVIEW_MISMATCH')
    const current = snapshot(id, editing)
    if (current.fingerprint !== plan.entries[i].fingerprint) fail('CONFLICT')
    return current
  }))
  return { deleted: entries.map((entry, i) => atIndex(i, () => archive(entry))) }
}

function restoreOne(trashId: string) {
  const db = getDb()
  const archived = db.prepare(`SELECT * FROM agent_trash WHERE trash_id=? AND agent_visible(path_key)`).get(trashId) as
    { resource_json: string, tags_json: string, note_revision: string | null } | undefined
  if (!archived) fail('NOT_FOUND')
  const resource = JSON.parse(archived.resource_json) as Resource
  if (resource.is_private || getResourceById(resource.id) || getResourceByPath(resource.file_path)) fail('CONFLICT')
  if (archived.note_revision && savedNote(dataDir, resource.file_path)?.revision !== archived.note_revision) fail('CONFLICT')
  restoreResource(resource)
  const attach = db.prepare('INSERT INTO resource_tags(resource_id,tag_id,source,assigned_at) VALUES (?,?,?,?)')
  for (const tag of JSON.parse(archived.tags_json)) {
    attach.run(resource.id, createTag(tag.name).id, tag.source, tag.assigned_at)
  }
  transfer(resource.id, true)
  db.prepare('DELETE FROM agent_trash WHERE trash_id=?').run(trashId)
  return { id: resource.id }
}

export function restore(trashIds: string[]) {
  if (new Set(trashIds).size !== trashIds.length) fail('DUPLICATE_ID')
  return { restored: trashIds.map((id, i) => atIndex(i, () => restoreOne(id))) }
}
