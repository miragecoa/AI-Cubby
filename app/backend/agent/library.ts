import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, win32 } from 'node:path'
import { z } from 'zod'
import { agentHome, readConnection, serverConfig } from './connection'
import { revision, savedNote } from './notes'
import { sendWrite } from './bridge'
import type { TrashPage } from '../../shared/agent'

const pageOffset = z.number().int().min(0).max(100_000_000).optional()
const id = z.string().min(1).max(128)
const title = z.string().trim().min(1).max(160).regex(/^[^\x00-\x1f]+$/)
const tagList = z.array(z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f]+$/)).max(32)
const text = z.string().max(120_000).refine(s => !s.includes('\0'))
const expected = z.string().regex(/^[0-9a-f]{64}$/)
const categories = z.enum(['app', 'game', 'document', 'image', 'video', 'music', 'novel', 'comic', 'other'])
const edits = {
  'create-note': z.strictObject({ title, text, tags: tagList.optional() }),
  'edit-note': z.strictObject({
    id, revision: expected, mode: z.enum(['append', 'replace', 'replace-text']),
    text, find: z.string().min(1).max(32_000).optional()
  }),
  'add-resource': z.strictObject({
    path: z.string().trim().min(1).max(4096).regex(/^[^\x00-\x1f]+$/), title: title.optional(),
    type: categories.optional(), tags: tagList.optional(), description: z.string().max(8000).optional()
  }),
  'update-resource': z.strictObject({
    id, revision: expected, title: title.optional(), description: z.string().max(8000).optional(),
    type: categories.optional(), pinned: z.boolean().optional(), quickPanel: z.boolean().optional(),
    addTags: tagList.optional(), removeTags: tagList.optional()
  })
}
const reads = {
  search: z.strictObject({
    query: z.string().trim().max(160).optional(),
    tag: z.string().trim().min(1).max(120).optional(),
    pinned: z.boolean().optional(),
    managedNote: z.boolean().optional(),
    addedBefore: z.number().int().positive().optional(),
    type: z.enum(['app', 'game', 'document', 'image', 'video', 'music', 'webpage', 'folder', 'novel', 'comic', 'other']).optional(),
    sort: z.enum(['added', 'recent', 'frequent']).optional(),
    limit: z.number().int().min(1).max(50).optional(),
    offset: pageOffset
  }),
  get: z.strictObject({ id }),
  'read-note': z.strictObject({ id, offset: pageOffset }),
  'list-trash': z.strictObject({ offset: pageOffset, limit: z.number().int().min(1).max(50).optional() })
}

export const writeSchemas = {
  ...edits,
  'batch-write': z.strictObject({
    operations: z.array(z.discriminatedUnion('action', [
      edits['create-note'].extend({ action: z.literal('create-note') }),
      edits['edit-note'].extend({ action: z.literal('edit-note') }),
      edits['add-resource'].extend({ action: z.literal('add-resource') }),
      edits['update-resource'].extend({ action: z.literal('update-resource') })
    ])).min(1).max(50)
  }),
  delete: z.strictObject({ ids: z.array(id).min(1).max(50), confirm: z.uuid().optional() }),
  restore: z.strictObject({ trashIds: z.array(z.uuid()).min(1).max(50) })
}
export const schemas = {
  status: z.strictObject({}),
  ...reads,
  ...writeSchemas,
  'batch-read': z.strictObject({
    operations: z.array(z.discriminatedUnion('action', [
      reads.search.extend({ action: z.literal('search') }),
      reads.get.extend({ action: z.literal('get') }),
      reads['read-note'].extend({ action: z.literal('read-note') }),
      reads['list-trash'].extend({ action: z.literal('list-trash') })
    ])).min(1).max(50)
  })
}
export type Action = keyof typeof schemas

const unavailable = { error: 'DISCONNECTED', message: 'Open AI-Cubby → Settings → AI assistants (设置 → AI 助手) and enable or repair the connection.' }
const denied = { error: 'ACCESS_DISABLED', message: 'Enable library access in AI-Cubby → Settings → AI assistants (设置 → AI 助手).' }
export const notFound = { error: 'NOT_FOUND', message: 'No accessible result.' }

export function normalized(path: string) {
  return win32.normalize(path).replace(/^\\\\\?\\/, '').replace(/\\+$/, '').toLowerCase()
}

// Use one filter for search, direct IDs, note text and writes.
export function prepareVisibility(db: Database.Database) {
  const paths = (table: 'ignored_paths' | 'blocked_dirs') =>
    (db.prepare('SELECT path FROM ' + table).all() as { path: string }[]).map(r => normalized(r.path))
  const ignored = new Set(paths('ignored_paths'))
  const blocked = paths('blocked_dirs')
  const hidden = db.prepare('SELECT type, file_path FROM resources WHERE is_private=1').all() as { type: string, file_path: string }[]
  for (const item of hidden) {
    if (item.type === 'folder') blocked.push(normalized(item.file_path))
    else ignored.add(normalized(item.file_path))
  }
  db.function('agent_visible', (path: string) => {
    const key = normalized(path)
    return Number(!ignored.has(key) && !blocked.some(dir => key === dir || key.startsWith(dir + '\\')))
  })
}
export const visible = `coalesce(r.is_private,0) = 0 AND coalesce(r.missing_at,0) = 0
  AND agent_visible(r.file_path)`
export const note = `r.type = 'document' AND lower(r.file_path) LIKE '%.aicnote'
  AND CASE WHEN json_valid(r.meta) THEN json_extract(r.meta, '$.managed_note') = 1 ELSE 0 END`
const tags = `FROM resource_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.resource_id=r.id
  AND (rt.source != 'dir' OR coalesce((SELECT value FROM settings WHERE key='autoDirTag'),'true') != 'false')`
const fields = `r.id, substr(r.title,1,512) AS title, r.type, r.added_at AS addedAt, (${note}) AS managedNote,
  CASE WHEN coalesce(r.stat_paused,0)=0 THEN r.open_count END AS openCount,
  CASE WHEN coalesce(r.stat_paused,0)=0 THEN r.last_run_at END AS lastUsedAt,
  (SELECT json_group_array(name) FROM
    (SELECT substr(t.name,1,120) AS name ${tags} ORDER BY t.name LIMIT 24)) AS tags`

function metadata(row: any) {
  return { ...row, managedNote: !!row.managedNote, tags: JSON.parse(row.tags) }
}

function search(db: Database.Database, input: z.infer<typeof schemas.search>) {
  const { query = '', type, limit = 10, offset = 0, sort = 'added' } = input
  const needle = query.toLowerCase()
  const order = { added: 'r.added_at', recent: 'r.last_run_at', frequent: 'r.open_count' }[sort]
  const usage = sort === 'added' ? '' : ' AND coalesce(r.stat_paused,0)=0 AND ' + order + ' > 0'
  const rows = db.prepare(`
    SELECT ${fields} FROM resources r WHERE ${visible} ${usage}
    AND (@pinned IS NULL OR coalesce(r.pinned,0)=@pinned)
    AND (@managedNote IS NULL OR coalesce((${note}),0)=@managedNote)
    AND (@addedBefore IS NULL OR r.added_at < @addedBefore)
    AND (@tag IS NULL OR EXISTS (SELECT 1 ${tags} AND t.name=@tag))
    AND (@type IS NULL OR r.type=@type) AND (@needle = '' OR agent_match(r.title,@needle) OR agent_match(coalesce(r.note,''),@needle)
      OR ((${note}) AND EXISTS (SELECT 1 FROM resource_content rc WHERE rc.resource_id=r.id AND rc.fetch_status='done' AND agent_match(coalesce(rc.text,''),@needle)))
      OR EXISTS (SELECT 1 ${tags} AND agent_match(t.name,@needle)))
    ORDER BY ${order} DESC, r.added_at DESC, r.rowid DESC LIMIT @limit OFFSET @offset`)
    .all({type: type ?? null, needle, limit: limit + 1, offset, tag: input.tag ?? null,
      pinned: input.pinned == null ? null : Number(input.pinned),
      managedNote: input.managedNote == null ? null : Number(input.managedNote),
      addedBefore: input.addedBefore ?? null})
  return { items: rows.slice(0, limit).map(metadata), nextOffset: rows.length > limit ? offset + limit : null }
}

// Thumbnail creation and routine path checks can run between preview and
// confirmation. Only user-visible fields, manual covers and usage affect identity.
function resourceRevision(db: Database.Database, id: string) {
  const raw = db.prepare('SELECT * FROM resources WHERE id=?').get(id) as Record<string, unknown>
  const { updated_at, last_path_check_at, cover_path, ...metadata } = raw
  const cover = typeof cover_path === 'string' && !/^auto-[a-f0-9]{64}\.png$/i.test(basename(cover_path)) ? cover_path : null
  const associations = db.prepare(`SELECT t.name, rt.source FROM resource_tags rt JOIN tags t ON t.id=rt.tag_id
    WHERE rt.resource_id=? ORDER BY t.id`).all(id)
  return revision(JSON.stringify([metadata, cover, associations]))
}

export function get(db: Database.Database, id: string) {
  const row: any = db.prepare(`SELECT ${fields}, r.file_path, substr(coalesce(r.note,''),1,8000) AS description,
    r.pinned, r.in_quickpanel AS quickPanel, r.updated_at AS updatedAt FROM resources r WHERE r.id=? AND ${visible}`).get(id)
  if (!row) return notFound
  row.revision = resourceRevision(db, id)
  row.pinned = !!row.pinned
  row.quickPanel = !!row.quickPanel
  const { file_path, ...item } = row
  if (item.type === 'webpage' || /^https?:/i.test(file_path)) {
    let origin: string | undefined
    try {
      const url = new URL(file_path)
      if (/^https?:$/.test(url.protocol)) origin = url.origin
    } catch { /* malformed bookmark */ }
    return { ...metadata(item), origin }
  }
  return { ...metadata(item), path: file_path }
}

function readNote(db: Database.Database, id: string, offset = 0) {
  const path = db.prepare(`SELECT r.file_path FROM resources r WHERE r.id=? AND ${visible} AND ${note}`).pluck().get(id)
  if (typeof path !== 'string') return notFound
  const saved = savedNote(dirname(db.name), path)
  if (!saved) return notFound
  const chunk = db.prepare('SELECT substr(?, ?, 8001)').pluck().get(saved.text, offset + 1) as string
  const chars = Array.from(chunk)
  return { id, text: chars.slice(0, 8000).join(''), revision: saved.revision, hasImages: saved.hasImages,
    truncated: false, nextOffset: chars.length > 8000 ? offset + 8000 : null }
}

export function listTrash(db: Database.Database, { limit = 20, offset = 0 }: z.infer<typeof reads['list-trash']>): TrashPage {
  const rows = db.prepare(`
    SELECT trash_id AS trashId, resource_id AS id, deleted_at AS deletedAt,
      substr(json_extract(resource_json,'$.title'),1,512) AS title, json_extract(resource_json,'$.type') AS type
    FROM agent_trash WHERE agent_visible(path_key)
    ORDER BY deleted_at DESC, rowid DESC LIMIT ? OFFSET ?`).all(limit + 1, offset) as TrashPage['items']
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null }
}

type ReadOperation = z.infer<typeof schemas['batch-read']>['operations'][number]
function readOne(db: Database.Database, op: ReadOperation) {
  switch (op.action) {
    case 'get': return get(db, op.id)
    case 'search': return search(db, op)
    case 'read-note': return readNote(db, op.id, op.offset)
    case 'list-trash': return listTrash(db, op)
  }
}

// Re-open read-only for every tool call. No long-lived handle survives a profile
// switch, a permission change or an application update.
export async function run(action: Action, args: unknown, entry: string) {
  const input = schemas[action].safeParse(args)
  if (!input.success) return { error: 'INVALID_ARGUMENTS', message: input.error.issues[0].message }
  let db: Database.Database | undefined
  try {
    const state = readConnection(agentHome())
    const config = serverConfig(entry)
    const server = state?.mcpServers.aicubby
    if (!state || server?.command !== config.command || server?.args[0] !== config.args[0]) return unavailable
    const root = dirname(dirname(dirname(state.dbPath)))
    const { active } = JSON.parse(readFileSync(join(root, 'profiles.json'), 'utf8'))
    if (join(root, 'profiles', active, 'resources.db') !== state.dbPath) return unavailable
    db = new Database(state.dbPath, { readonly: true, fileMustExist: true, timeout: 1200 })
    db.pragma('query_only = ON')
    if (db.prepare("SELECT value FROM settings WHERE key='consent_given'").pluck().get() !== '1') return unavailable
    const writable = state.readLibrary === true && state.writeLibrary === true && !!state.writeChannel
    if (action === 'status') {
      return { connected: true, name: 'AI-Cubby', version: state.version, access: writable ? 'read-write' : state.readLibrary === true ? 'read-only' : 'status-only',
        ...(writable ? { canDelete: state.deleteLibrary === true } : {}) }
    }
    if (state.readLibrary !== true) return denied
    if (Object.hasOwn(writeSchemas, action)) {
      if (!writable) return { error: 'WRITE_DISABLED', message: 'Enable creating and editing in Settings → AI assistants (设置 → AI 助手 → 允许新建和修改).' }
      if (action === 'delete' && state.deleteLibrary !== true) return { error: 'DELETE_DISABLED' }
      return sendWrite(state.writeChannel!, action, input.data)
    }
    db.function('agent_match', (s: string, needle: string) => Number(s.toLowerCase().includes(needle)))
    db.exec('BEGIN')
    prepareVisibility(db)
    if (action !== 'batch-read') return readOne(db, { ...input.data, action } as ReadOperation)
    const results: unknown[] = []
    let bytes = 0
    for (const op of schemas['batch-read'].parse(input.data).operations) {
      const result = readOne(db, op)
      bytes += Buffer.byteLength(JSON.stringify(result))
      if (bytes > 900_000) return { error: 'TOO_LARGE', message: 'Split this read into smaller batches.' }
      results.push(result)
    }
    return { results }
  } catch {
    if (db) return { error: 'QUERY_FAILED', message: 'Could not read the library. Try again after opening AI-Cubby.' }
    return unavailable
  } finally {
    db?.close()
  }
}
