import { randomUUID } from 'crypto'
import { basename, extname } from 'path'
import { existsSync } from 'fs'
import { readFile, stat as fileStat } from 'fs/promises'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { createTextMatcher } from '../search-body'
import { getDb } from './index'
import { getPathSize } from '../utils/path-size'

export interface Resource {
  id: string
  type: 'image' | 'game' | 'app' | 'video' | 'comic' | 'music' | 'novel' | 'folder' | 'document' | 'webpage' | 'other'
  title: string
  file_path: string
  cover_path?: string
  rating: number
  note?: string
  meta?: string
  added_at: number
  updated_at: number
  open_count: number
  total_run_time: number
  last_run_at: number | null
  pinned?: number
  user_modified?: number
  stat_paused?: number
  file_size?: number
  is_private?: number
  private_at?: number
  missing_at?: number
  last_path_check_at?: number
  tags?: Tag[]
}

export interface Tag {
  id: number
  name: string
  source?: string
  pinned?: number
}

export function isLocalResource(resource: { type: string; file_path: string; meta?: string }): boolean {
  if (resource.type === 'webpage' || /^https?:\/\//i.test(resource.file_path)) return false
  try {
    const meta = resource.meta ? JSON.parse(resource.meta) : null
    return !meta?.steam_appid && !meta?.windows_app_id
  } catch {
    return true
  }
}

// ── 资源查询 ────────────────────────────────────────────

export function getAllResources(type?: string, hidePrivate = false): Resource[] {
  const db = getDb()
  const priv = hidePrivate ? ' AND (is_private IS NULL OR is_private = 0)' : ''
  const rows = type
    ? db.prepare(`SELECT * FROM resources WHERE type = ?${priv} ORDER BY added_at DESC`).all(type)
    : db.prepare(`SELECT * FROM resources WHERE 1=1${priv} ORDER BY added_at DESC`).all()
  return attachResourceTags(rows as Resource[])
}

export interface ResourcePageCursor { addedAt: number; rowId: number }

export function getResourceHealthCandidates(): Array<Pick<Resource, 'id' | 'type' | 'file_path' | 'meta' | 'file_size' | 'missing_at'>> {
  return getDb().prepare('SELECT id, type, file_path, meta, file_size, missing_at FROM resources').all() as
    Array<Pick<Resource, 'id' | 'type' | 'file_path' | 'meta' | 'file_size' | 'missing_at'>>
}

export function getResourcePage(cursor?: ResourcePageCursor, hidePrivate = false): {
  resources: Resource[]; nextCursor: ResourcePageCursor | null
} {
  if (cursor !== undefined && (!cursor || !Number.isSafeInteger(cursor.addedAt)
    || !Number.isSafeInteger(cursor.rowId) || cursor.rowId <= 0)) throw new Error('Invalid resource page cursor')
  const conditions = ['1=1']
  const params: number[] = []
  if (hidePrivate) conditions.push('(is_private IS NULL OR is_private = 0)')
  if (cursor) {
    conditions.push('(added_at <= ? AND (added_at < ? OR rowid > ?))')
    params.push(cursor.addedAt, cursor.addedAt, cursor.rowId)
  }
  const rows = getDb().prepare(`SELECT *, rowid AS __rowid FROM resources
    WHERE ${conditions.join(' AND ')} ORDER BY added_at DESC, rowid ASC LIMIT 200
  `).all(...params) as Array<Resource & { __rowid: number }>
  const last = rows.at(-1)
  return {
    resources: attachResourceTags(rows.map(({ __rowid, ...resource }) => resource)),
    nextCursor: rows.length === 200 && last ? { addedAt: last.added_at, rowId: last.__rowid } : null,
  }
}

export function getResourceById(id: string): Resource | null {
  const db = getDb()
  const row = db.prepare('SELECT * FROM resources WHERE id = ?').get(id) as Resource | undefined
  return row ? attachTags(row) : null
}

export function getResourceByPath(filePath: string): Resource | null {
  const db = getDb()
  const row = db.prepare('SELECT * FROM resources WHERE LOWER(file_path) = LOWER(?)').get(filePath) as Resource | undefined
  return row ? attachTags(row) : null
}

export function upsertResource(
  data: Omit<Resource, 'id' | 'added_at' | 'updated_at' | 'tags' | 'open_count' | 'total_run_time' | 'last_run_at'> & { id?: string; open_count?: number; total_run_time?: number; last_run_at?: number | null },
  updateTitle = false
): Resource | null {
  const db = getDb()
  const now = Date.now()
  const id = data.id ?? randomUUID()

  // updateTitle=true：仅升级未被用户修改的标题（如 "chrome" → "Google Chrome"）
  // updateTitle=false（默认）：已存在则跳过，避免覆盖用户手动改过的名称
  const onConflict = updateTitle
    ? 'DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at WHERE resources.title != excluded.title AND COALESCE(resources.user_modified, 0) = 0'
    : 'DO NOTHING'

  const fileSize = getPathSize(data.file_path)
  const relocated = restoreMovedResource(data.file_path, fileSize)
  if (relocated) return relocated
  const info = db.prepare(`
    INSERT INTO resources (id, type, title, file_path, cover_path, rating, note, meta, added_at, updated_at, file_size)
    VALUES (@id, @type, @title, @file_path, @cover_path, @rating, @note, @meta, @added_at, @updated_at, @file_size)
    ON CONFLICT(file_path) ${onConflict}
  `).run({ cover_path: null, note: null, meta: null, ...data, id, added_at: now, updated_at: now, file_size: fileSize })

  // changes=0 且 DO NOTHING：说明已存在且未变更，返回 null 让调用方跳过 onNewEntry
  if (info.changes === 0) return null

  // 新插入 or 标题被更新：通过 file_path 查出真实记录（冲突时原 id 未写入）
  const rawRow = db.prepare('SELECT * FROM resources WHERE file_path = ?').get(data.file_path) as Resource | undefined
  if (!rawRow) return getResourceById(id)

  // Auto-tag BEFORE attachTags so returned resource already includes dir tags
  autoTagByDir(rawRow.id, data.file_path, data.type as Resource['type'])

  // 必须调用 attachTags()，否则 DO UPDATE 路径返回裸行（无 tags），导致前端用无标签快照覆盖 store
  return attachTags(rawRow)
}

export function updateResource(id: string, data: Partial<Resource>): void {
  const db = getDb()
  const now = Date.now()
  const updates = { ...data }
  if (typeof data.file_path === 'string') {
    const conflict = db.prepare('SELECT id FROM resources WHERE LOWER(file_path) = LOWER(?) AND id != ?')
      .get(data.file_path, id)
    if (conflict) throw new Error('RESOURCE_PATH_CONFLICT')
    const current = db.prepare('SELECT * FROM resources WHERE id = ?').get(id) as Resource | undefined
    if (current) {
      const resource = { ...current, ...data }
      updates.missing_at = isLocalResource(resource) && !existsSync(resource.file_path)
        ? current.missing_at || now : 0
      updates.last_path_check_at = now
    }
  }
  const fields = Object.keys(updates)
    .filter((k) => k !== 'id' && k !== 'added_at')
    .map((k) => `${k} = @${k}`)
    .join(', ')

  db.prepare(`UPDATE resources SET ${fields}, updated_at = ${now} WHERE id = @id`)
    .run({ ...updates, id })
}

/** 进程启动时调用：open_count +1，更新 last_run_at，返回更新后的资源（stat_paused=1 时跳过统计） */
/**
 * A recently imported file may be the same library resource after the user moved it.
 * Reuse the old record only when its old path is gone and the filename + byte size make
 * the match unique. This retains tags, covers, notes, and usage statistics.
 */
export function restoreMovedResource(filePath: string, fileSize: number): Resource | null {
  if (!fileSize || !existsSync(filePath)) return null

  const db = getDb()
  const name = basename(filePath).toLocaleLowerCase()
  const candidates = db.prepare(`
    SELECT * FROM resources
    WHERE file_size = ? AND LOWER(file_path) != LOWER(?)
  `).all(fileSize, filePath) as Resource[]

  const matches = candidates.filter((candidate) => {
    if (!isLocalResource(candidate)) return false
    if (basename(candidate.file_path).toLocaleLowerCase() !== name) return false
    return !existsSync(candidate.file_path)
  })
  if (matches.length !== 1) return null

  const match = matches[0]
  const now = Date.now()
  db.prepare(`
    UPDATE resources
    SET file_path = ?, file_size = ?, missing_at = 0, last_path_check_at = ?, updated_at = ?
    WHERE id = ?
  `).run(filePath, fileSize, now, now, match.id)
  return getResourceById(match.id)
}

export function recordProcessStart(resourceId: string): Resource | null {
  const now = Date.now()
  getDb().prepare(`
    UPDATE resources SET open_count = COALESCE(open_count, 0) + 1, last_run_at = ?, updated_at = ?
    WHERE id = ? AND (stat_paused IS NULL OR stat_paused = 0)
  `).run(now, now, resourceId)
  return getResourceById(resourceId)
}

/** 进程退出时调用：total_run_time 累加本次秒数，返回更新后的资源（stat_paused=1 时跳过统计） */
export function recordProcessStop(resourceId: string, elapsedSeconds: number): Resource | null {
  const now = Date.now()
  getDb().prepare(`
    UPDATE resources SET total_run_time = COALESCE(total_run_time, 0) + ?, updated_at = ?
    WHERE id = ? AND (stat_paused IS NULL OR stat_paused = 0)
  `).run(elapsedSeconds, now, resourceId)
  return getResourceById(resourceId)
}

export function addManualResource(data: {
  type: string
  title: string
  file_path: string
  note?: string
  meta?: string
  skipDirTags?: boolean
}): { resource: Resource; existed: boolean } {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM resources WHERE file_path = ?').get(data.file_path) as Resource | undefined
  if (existing) {
    return { resource: attachTags(existing), existed: true }
  }
  const id = randomUUID()
  const now = Date.now()
  const local = isLocalResource(data)
  const fileSize = local ? getPathSize(data.file_path) : 0
  const relocated = local ? restoreMovedResource(data.file_path, fileSize) : null
  if (relocated) return { resource: relocated, existed: true }
  db.prepare(`
    INSERT INTO resources (id, type, title, file_path, cover_path, rating, note, meta, added_at, updated_at, file_size)
    VALUES (@id, @type, @title, @file_path, NULL, 0, @note, @meta, @added_at, @updated_at, @file_size)
  `).run({ id, type: data.type, title: data.title, file_path: data.file_path, note: data.note ?? null, meta: data.meta ?? null, added_at: now, updated_at: now, file_size: fileSize })
  if (!data.skipDirTags) autoTagByDir(id, data.file_path, data.type as Resource['type'])
  return { resource: getResourceById(id)!, existed: false }
}

export function removeResource(id: string): void {
  getDb().prepare('DELETE FROM resources WHERE id = ?').run(id)
}

export function upsertInstalledApp(data: { title: string; filePath: string; appId?: string }): Resource | null {
  const byPath = getResourceByPath(data.filePath)
  const byId = data.appId ? getDb().prepare(`
    SELECT id FROM resources
    WHERE CASE WHEN json_valid(meta) THEN json_extract(meta, '$.windows_app_id') END = ? COLLATE NOCASE
    LIMIT 1
  `).get(data.appId) as { id: string } | undefined : undefined
  let existing = byPath || (byId ? getResourceById(byId.id) : null)
  if (!existing) {
    const added = addManualResource({
      type: 'app', title: data.title, file_path: data.filePath,
      meta: data.appId ? JSON.stringify({ windows_app_id: data.appId }) : undefined,
      skipDirTags: !!data.appId,
    })
    if (!added.existed) return added.resource
    existing = added.resource
  }
  const updates: Partial<Resource> = {}
  if (existing.file_path.toLowerCase() !== data.filePath.toLowerCase()) updates.file_path = data.filePath
  if (data.appId) {
    let meta: Record<string, unknown> = {}
    try {
      const value = JSON.parse(existing.meta || '{}')
      if (value && typeof value === 'object' && !Array.isArray(value)) meta = value
    } catch { /* replace unusable metadata with the registered launch identity */ }
    if (meta.windows_app_id !== data.appId) updates.meta = JSON.stringify({ ...meta, windows_app_id: data.appId })
  }
  const executable = basename(existing.file_path).toLowerCase()
  if (!existing.user_modified && (existing.title.toLowerCase() === executable || existing.title.toLowerCase() === executable.replace(/\.exe$/, ''))
    && existing.title !== data.title) updates.title = data.title
  if (existing.missing_at) updates.missing_at = 0
  if (!Object.keys(updates).length) return null
  updateResource(existing.id, updates)
  return getResourceById(existing.id)
}

/** 撤销忽略：将完整资源数据（含标签）写回数据库 */
export function restoreResource(resource: Resource): Resource | null {
  const db = getDb()
  // Older snapshots can omit size. Leave directories to the bounded startup backfill.
  const snapshot = isLocalResource(resource) && resource.type !== 'folder'
    ? { ...resource, file_size: resource.file_size ?? getPathSize(resource.file_path) }
    : resource
  return db.transaction(() => {
    const existing = getResourceByPath(resource.file_path)
    const id = existing?.id ?? resource.id
    const columns = ['type', 'title', 'file_path', 'cover_path', 'rating', 'note', 'meta', 'added_at', 'updated_at',
      'open_count', 'total_run_time', 'last_run_at', 'file_size', 'pinned', 'user_modified', 'stat_paused',
      'is_private', 'private_at', 'missing_at', 'last_path_check_at', 'pin_order', 'pin_group_id', 'in_quickpanel']
      .filter(key => Object.hasOwn(snapshot, key))
    db.prepare(`INSERT INTO resources (id, ${columns.join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})
      ON CONFLICT(id) DO UPDATE SET ${columns.map(key => `${key}=excluded.${key}`).join(', ')}`
    ).run(id, ...columns.map(key => snapshot[key as keyof Resource]))
    for (const tag of resource.tags ?? []) {
      db.prepare('INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)').run(tag.id, tag.name)
      db.prepare('INSERT OR IGNORE INTO resource_tags (resource_id, tag_id, source, assigned_at) VALUES (?, ?, ?, ?)').run(id, tag.id, tag.source ?? 'manual', Date.now())
    }
    return getResourceById(id)
  })()
}

export function isIgnored(filePath: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM ignored_paths WHERE path = @path UNION ALL SELECT 1 FROM agent_trash WHERE path_key = @path LIMIT 1')
    .get({ path: filePath.toLowerCase() })
}

export function addIgnoredPath(filePath: string): void {
  getDb().prepare('INSERT OR IGNORE INTO ignored_paths (path, added_at) VALUES (?, ?)').run(filePath.toLowerCase(), Date.now())
}

export function getAllIgnoredPaths(): string[] {
  return (getDb().prepare('SELECT path FROM ignored_paths ORDER BY added_at DESC, rowid DESC').all() as { path: string }[])
    .map(r => r.path)
}

export function removeIgnoredPath(filePath: string): void {
  getDb().prepare('DELETE FROM ignored_paths WHERE path = ?').run(filePath.toLowerCase())
}

export function removeResourceByPath(filePath: string): void {
  getDb().prepare('DELETE FROM resources WHERE file_path = ?').run(filePath)
}

export type ResourceCleanupMode = 'all' | 'missing' | 'ignoredMissing'

export interface ResourceCleanupResult {
  resources: number
  ignored: number
}

function isLocalPath(filePath: string): boolean {
  return !/^(?:https?:|steam:)/i.test(filePath)
}

function removeOrphanTags(): void {
  getDb().prepare(`
    DELETE FROM tags
    WHERE NOT EXISTS (
      SELECT 1 FROM resource_tags WHERE resource_tags.tag_id = tags.id
    )
  `).run()
}

/** Removes library records only. Original files on disk are never changed. */
export function cleanupResources(mode: ResourceCleanupMode): ResourceCleanupResult {
  const db = getDb()
  const missingResourceIds = getAllResources()
    .filter(resource => isLocalResource(resource) && !existsSync(resource.file_path))
    .map(resource => resource.id)
  const missingIgnoredPaths = getAllIgnoredPaths()
    .filter(filePath => isLocalPath(filePath) && !existsSync(filePath))

  const removeMissingResources = () => {
    if (missingResourceIds.length === 0) return 0
    const placeholders = missingResourceIds.map(() => '?').join(', ')
    return db.prepare(`DELETE FROM resources WHERE id IN (${placeholders})`).run(...missingResourceIds).changes
  }
  const removeMissingIgnoredPaths = () => {
    if (missingIgnoredPaths.length === 0) return 0
    const remove = db.prepare('DELETE FROM ignored_paths WHERE path = ?')
    for (const filePath of missingIgnoredPaths) remove.run(filePath)
    return missingIgnoredPaths.length
  }

  if (mode === 'all') {
    return db.transaction(() => {
      const resources = removeMissingResources()
      const ignored = removeMissingIgnoredPaths()
      removeOrphanTags()
      return { resources, ignored }
    })()
  }

  if (mode === 'missing') {
    if (missingResourceIds.length === 0) return { resources: 0, ignored: 0 }
    return db.transaction(() => {
      const resources = removeMissingResources()
      removeOrphanTags()
      return { resources, ignored: 0 }
    })()
  }

  if (missingIgnoredPaths.length === 0) return { resources: 0, ignored: 0 }
  return { resources: 0, ignored: db.transaction(removeMissingIgnoredPaths)() }
}

// ── 黑名单目录 ───────────────────────────────────────────

let _blockedDirsCache: string[] | null = null

export function getBlockedDirs(): string[] {
  if (_blockedDirsCache) return _blockedDirsCache
  _blockedDirsCache = (getDb().prepare('SELECT path FROM blocked_dirs ORDER BY path').all() as { path: string }[])
    .map(r => r.path)
  return _blockedDirsCache
}

export function addBlockedDir(dirPath: string): void {
  const normalized = dirPath.replace(/[/\\]+$/, '')
  getDb().prepare('INSERT OR IGNORE INTO blocked_dirs (path) VALUES (?)').run(normalized)
  _blockedDirsCache = null
}

export function removeBlockedDir(dirPath: string): void {
  getDb().prepare('DELETE FROM blocked_dirs WHERE path = ?').run(dirPath)
  _blockedDirsCache = null
}

export function isBlockedDir(filePath: string): boolean {
  const dirs = getBlockedDirs()
  const lower = filePath.toLowerCase()
  return dirs.some(d => lower.startsWith(d.toLowerCase() + '\\') || lower.startsWith(d.toLowerCase() + '/'))
}

/** 返回所有 type='app' 的资源（用于启动时 Steam 批量迁移扫描） */
export function getAllAppResources(): Resource[] {
  const db = getDb()
  const rows = db.prepare("SELECT * FROM resources WHERE type = 'app'").all() as Resource[]
  return attachResourceTags(rows)
}

/**
 * 将已存在的 app 资源升级为 Steam 游戏（保留用户手动修改的数据）：
 * - type：仅当当前为 'app' 时升级为 'game'
 * - title：仅当用户未修改且当前标题与 exe 文件名相同时才替换
 * - cover_path：仅当当前为 null 时写入
 * 若无需任何变更则返回 null。
 */
export function upgradeSteamGame(
  filePath: string,
  info: { name: string; coverPath: string | null; appId?: string }
): Resource | null {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM resources WHERE file_path = ?').get(filePath) as Resource | undefined
  if (!existing) return null

  const updates: Partial<Resource> = {}

  if (existing.type === 'app') {
    updates.type = 'game' as any
  }

  // 尊重显式修改标记，即使用户选用的名称恰好等于文件名。
  const exeBase = basename(filePath, extname(filePath)).toLowerCase()
  if (!existing.user_modified && existing.title.toLowerCase() === exeBase) {
    updates.title = info.name
  }

  // 封面仅在用户尚未设置时写入
  if (!existing.cover_path && info.coverPath) {
    updates.cover_path = info.coverPath
  }

  // 存储 Steam AppID 到 meta（用于 steam:// 协议启动）
  if (info.appId) {
    const existingMeta = existing.meta ? (() => { try { return JSON.parse(existing.meta!) } catch { return {} } })() : {}
    if (!existingMeta.steam_appid) {
      existingMeta.steam_appid = info.appId
      updates.meta = JSON.stringify(existingMeta) as any
    }
  }

  if (Object.keys(updates).length === 0) return null

  updateResource(existing.id, updates)
  return getResourceById(existing.id)
}

// ── 批量操作 ──────────────────────────────────────────────

/** 批量删除资源（含 resource_tags 级联），返回删除行数 */
export function batchRemoveResources(ids: string[]): number {
  if (ids.length === 0) return 0
  const db = getDb()
  const ph = ids.map(() => '?').join(',')
  db.prepare(`DELETE FROM resource_tags WHERE resource_id IN (${ph})`).run(...ids)
  return db.prepare(`DELETE FROM resources WHERE id IN (${ph})`).run(...ids).changes
}

/** 批量替换路径前缀（换盘符），返回受影响行数 */
export function batchReplacePath(oldPrefix: string, newPrefix: string): number {
  const db = getDb()
  const resources = db.prepare("SELECT id, file_path FROM resources WHERE file_path LIKE ? || '%'")
    .all(oldPrefix) as Array<Pick<Resource, 'id' | 'file_path'>>
  return db.transaction(() => {
    for (const resource of resources) {
      updateResource(resource.id, { file_path: newPrefix + resource.file_path.slice(oldPrefix.length) })
    }
    return resources.length
  })()
}

// ── 标签查询 ────────────────────────────────────────────

export function getAllTags(): Tag[] {
  return getDb().prepare('SELECT * FROM tags ORDER BY name').all() as Tag[]
}

/** 按资源类型获取标签，附带该类型下的使用计数。
 *  type 为空时统计所有类型。只返回至少使用过一次的标签。
 *  sort: 'count'(默认) | 'name' | 'lastUsed' | 'lastAssigned' */
export function getTagsForType(type?: string, sort = 'count'): Array<{ id: number; name: string; count: number; pinned: number }> {
  const db = getDb()
  const ORDER_MAP: Record<string, string> = {
    count:        'count DESC, t.name ASC',
    name:         't.name ASC',
    lastUsed:     't.last_clicked_at DESC, count DESC',
    lastAssigned: 'MAX(rt.assigned_at) DESC, count DESC',
  }
  const orderBy = ORDER_MAP[sort] ?? ORDER_MAP.count
  const dirFilter = _showDirTags ? '' : `AND rt.source != 'dir'`
  const typeFilter = type ? `WHERE r.type = ? ${dirFilter}` : (dirFilter ? `WHERE 1=1 ${dirFilter}` : '')
  const params = type ? [type] : []
  return db.prepare(`
    SELECT t.id, t.name, t.pinned, COUNT(rt.resource_id) AS count
    FROM tags t
    JOIN resource_tags rt ON t.id = rt.tag_id
    JOIN resources r ON rt.resource_id = r.id
    ${typeFilter}
    GROUP BY t.id
    ORDER BY t.pinned DESC, ${orderBy}
  `).all(...params) as Array<{ id: number; name: string; count: number; pinned: number }>
}

export function getAllTagsForManage(): Array<{ id: number; name: string; pinned: number }> {
  return getDb().prepare('SELECT id, name, pinned FROM tags ORDER BY pinned DESC, name ASC').all() as Array<{ id: number; name: string; pinned: number }>
}

export function updateTagName(id: number, name: string): void {
  getDb().prepare('UPDATE tags SET name = ? WHERE id = ?').run(name.trim(), id)
}

export function setTagPinned(id: number, pinned: number): void {
  getDb().prepare('UPDATE tags SET pinned = ? WHERE id = ?').run(pinned, id)
}

export function createTag(name: string): Tag {
  const db = getDb()
  db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)').run(name)
  return db.prepare('SELECT * FROM tags WHERE name = ?').get(name) as Tag
}

export function removeTag(id: number): void {
  getDb().prepare('DELETE FROM tags WHERE id = ?').run(id)
}

export function touchTag(id: number): void {
  getDb().prepare('UPDATE tags SET last_clicked_at = ? WHERE id = ?').run(Date.now(), id)
}

export function addTagToResource(resourceId: string, tagId: number, source = 'manual'): void {
  const now = Date.now()
  const db = getDb()
  db.prepare('INSERT OR IGNORE INTO resource_tags (resource_id, tag_id, source, assigned_at) VALUES (?, ?, ?, ?)').run(resourceId, tagId, source, now)
  // 如果已存在，更新 assigned_at（使最近使用的标签排在前面）
  db.prepare('UPDATE resource_tags SET assigned_at = ? WHERE resource_id = ? AND tag_id = ? AND assigned_at < ?').run(now, resourceId, tagId, now)
}

export function removeTagFromResource(resourceId: string, tagId: number): void {
  getDb()
    .prepare('DELETE FROM resource_tags WHERE resource_id = ? AND tag_id = ?')
    .run(resourceId, tagId)
}

// Directory names too generic to be useful as tags (lowercase)
const SKIP_DIR_NAMES = new Set([
  'bin', 'x64', 'x86', 'x86_64', 'amd64', 'arm64', 'win32', 'win64',
  'lib', 'libs', 'dll', 'dlls',
  'application', 'app', 'apps',
  'release', 'debug', 'build', 'dist', 'out', 'output', 'obj',
  'windows', 'system32', 'syswow64', 'sysarm64', 'winsxs',
  'users', 'desktop', 'documents', 'downloads', 'appdata', 'local', 'roaming', 'temp', 'tmp',
  'common', 'shared', 'resources', 'assets', 'data', 'content', 'locale', 'locales',
  'current', 'latest', 'version', 'versions',
  'program files', 'program files (x86)',
])

/**
 * Auto-tag a resource with ALL ancestor directory names (source='dir').
 * e.g. C:\project\hw\xxx.exe → tags: "C盘"/"disk c", "project", "hw"
 * Skips webpage resources (their file_path is a URL, not a filesystem path).
 */
export function autoTagByDir(resourceId: string, filePath: string, type?: Resource['type']): void {
  if (!_showDirTags) return
  // Webpages have URLs as file_path — skip entirely
  if (type === 'webpage' || /^https?:\/\//i.test(filePath)) return

  const lang = getSetting('language') ?? 'zh'
  const isChinese = lang.startsWith('zh')

  // Normalize separators and split; drop the filename (last segment)
  const segments = filePath.replace(/\\/g, '/').split('/').slice(0, -1)

  for (const seg of segments) {
    if (!seg) continue

    let tagName: string
    // Drive letter (e.g. "C:") → "C盘" or "disk c"
    if (/^[a-zA-Z]:$/.test(seg)) {
      tagName = isChinese ? `${seg[0].toUpperCase()}盘` : `disk ${seg[0].toLowerCase()}`
    } else {
      tagName = seg.toLowerCase()
    }

    if (tagName.length < 2) continue
    if (/^\d[\d.]*$/.test(tagName)) continue
    if (SKIP_DIR_NAMES.has(tagName)) continue

    const tag = createTag(tagName)
    addTagToResource(resourceId, tag.id, 'dir')
  }
}

/**
 * One-time retroactive migration: apply dir tags to all existing resources that
 * don't have one yet. Guarded by a settings flag so it only runs once per profile.
 */
export function runDirTagMigration(): void {
  const db = getDb()
  const done = (db.prepare(`SELECT value FROM settings WHERE key = 'dir_tag_v1'`).get() as any)?.value
  if (done === '1') return
  _applyDirTagsToAll(db)
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('dir_tag_v1', '1')`).run()
}

/** Re-fetch all dir tags: wipes existing source='dir' tags and rebuilds from scratch. */
export function reFetchDirTags(): void {
  const db = getDb()
  db.prepare(`DELETE FROM resource_tags WHERE source = 'dir'`).run()
  // Also remove tags that are now orphaned (no resources use them)
  db.prepare(`DELETE FROM tags WHERE id NOT IN (SELECT DISTINCT tag_id FROM resource_tags)`).run()
  _applyDirTagsToAll(db)
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('dir_tag_v1', '1')`).run()
}

/** Remove old path tags from in-app notes created before they became exempt. */
export function cleanupDirTagsForManagedNotes(): number {
  const db = getDb()
  const rows = db.prepare(`SELECT id, meta FROM resources WHERE meta IS NOT NULL AND meta != ''`).all() as Array<{ id: string; meta: string }>
  const ids = rows.flatMap((row) => {
    try { return JSON.parse(row.meta)?.managed_note ? [row.id] : [] } catch { return [] }
  })
  if (!ids.length) return 0
  const placeholders = ids.map(() => '?').join(', ')
  return db.prepare(`DELETE FROM resource_tags WHERE source = 'dir' AND resource_id IN (${placeholders})`).run(...ids).changes
}

function isDirTagExempt(meta: string | null | undefined): boolean {
  try { return Boolean(meta && JSON.parse(meta)?.managed_note) } catch { return false }
}

function _applyDirTagsToAll(db: ReturnType<typeof getDb>): void {
  const rows = db.prepare(`
    SELECT r.id, r.file_path, r.type, r.meta FROM resources r
    WHERE r.file_path IS NOT NULL AND r.file_path != ''
      AND r.type != 'webpage'
  `).all() as Array<{ id: string; file_path: string; type: Resource['type']; meta: string | null }>
  // Temporarily force-enable so tags are always written to DB
  // (visibility is controlled separately by _showDirTags at query time)
  const prev = _showDirTags
  _showDirTags = true
  for (const r of rows) {
    if (isDirTagExempt(r.meta)) continue
    try { autoTagByDir(r.id, r.file_path, r.type) } catch { /* skip malformed paths */ }
  }
  _showDirTags = prev
  console.log(`[dir-tag] tagged ${rows.length} resources`)
}

// ── Dir-tag visibility (controlled by setting) ──────────────────────────────

let _showDirTags = true

export function setShowDirTags(v: boolean): void {
  _showDirTags = v
}

// ── 搜索 ────────────────────────────────────────────────

// 提取搜索 token：CJK 串做 bigram（2字滑动窗口）+ 拉丁单词（≥3字母）
// "看视频" → ["看视", "视频"]，OR 匹配，能命中标题"视频"
function extractTokens(query: string): string[] {
  const tokens = new Set<string>()
  const cjkRuns = query.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) ?? []
  for (const run of cjkRuns) {
    for (let i = 0; i <= run.length - 2; i++) {
      tokens.add(run.slice(i, i + 2))
    }
  }
  const latin = query.match(/[a-zA-Z]{3,}/g) ?? []
  for (const w of latin) tokens.add(w)
  return [...tokens]
}

async function readSearchableTextDocument(filePath: string): Promise<string | null> {
  const ext = extname(filePath).toLowerCase()
  if (ext !== '.md' && ext !== '.txt' && ext !== '.aicnote') return null
  try {
    const stat = await fileStat(filePath)
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) return null
    const raw = await readFile(filePath, 'utf8')
    if (ext !== '.aicnote') return raw
    const parsed = JSON.parse(raw)
    if (parsed?.type !== 'ai-cubby-note' || !Array.isArray(parsed.blocks)) return ''
    return parsed.blocks
      .map((block: any) => block?.type === 'text' ? String(block.text ?? '') : String(block?.alt ?? ''))
      .join('\n')
  } catch {
    return null
  }
}

export async function searchResources(query: string, type?: string, signal?: AbortSignal): Promise<Resource[]> {
  const cancelled = () => signal?.aborted === true
  const db = getDb()
  const safeTypeClause = type ? `AND r.type = ?` : ''
  const safeTypeParams = type ? [type] : []

  // 第一步：FTS5 全文搜索（精准）
  let rows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN resources_fts fts ON r.rowid = fts.rowid
    WHERE resources_fts MATCH ?
    ${safeTypeClause}
    ORDER BY rank
    LIMIT 100
  `).all(query + '*', ...safeTypeParams) as Resource[]

  console.log(`[search] query="${query}" fts_hits=${rows.length}`)

  // 第二步：FTS 无结果时，用 token 子串回退（LIKE）
  if (rows.length === 0) {
    const tokens = extractTokens(query)
    console.log(`[search] tokens=${JSON.stringify(tokens)}`)
    if (tokens.length > 0) {
      const conditions = tokens.map(() => `(r.title LIKE ? OR r.file_path LIKE ?)`).join(' OR ')
      const params = tokens.flatMap(t => [`%${t}%`, `%${t}%`])
      rows = db.prepare(`
        SELECT r.* FROM resources r
        WHERE (${conditions})
        ${safeTypeClause}
        ORDER BY r.added_at DESC
        LIMIT 100
      `).all(...params, ...safeTypeParams) as Resource[]
      console.log(`[search] like_hits=${rows.length} params=${JSON.stringify(params)}`)
    } else {
      console.log(`[search] no tokens extracted, skipping LIKE fallback`)
    }
  }

  const seen = new Set(rows.map(r => r.id))
  const contentTokens = extractTokens(query)
  const textNeedles = [query, ...contentTokens].map(s => s.toLowerCase()).filter(Boolean)
  const contentParts = ['rc.text LIKE ?']
  const contentParams: unknown[] = [`%${query}%`]
  for (const token of contentTokens) {
    contentParts.push('rc.text LIKE ?')
    contentParams.push(`%${token}%`)
  }
  const contentRows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN resource_content rc ON rc.resource_id = r.id
    WHERE (${contentParts.join(' OR ')})
    ${safeTypeClause}
    ORDER BY COALESCE(rc.fetched_at, 0) DESC, r.updated_at DESC
    LIMIT 100
  `).all(...contentParams, ...safeTypeParams) as Resource[]
  for (const row of contentRows) {
    if (!seen.has(row.id)) {
      rows.push(row)
      seen.add(row.id)
    }
  }
  console.log(`[search] content_hits=${contentRows.length} total=${rows.length}`)

  const pinyinContentRows = db.prepare(`
    SELECT r.*, rc.text AS __content_text FROM resources r
    JOIN resource_content rc ON rc.resource_id = r.id
    WHERE LENGTH(COALESCE(rc.text, '')) > 0
    ${safeTypeClause}
    ORDER BY COALESCE(rc.fetched_at, 0) DESC, r.updated_at DESC
    LIMIT 300
  `).all(...safeTypeParams) as Array<Resource & { __content_text?: string }>
  const matcher = createTextMatcher(signal)
  try {
    let pinyinContentHits = 0
    for (const row of pinyinContentRows) {
      await yieldToEventLoop()
      if (cancelled()) return []
      if (seen.has(row.id)) continue
      if (!await matcher.matches(String(row.__content_text ?? '').slice(0, 80_000), textNeedles)) continue
      const { __content_text, ...resource } = row
      rows.push(resource)
      seen.add(row.id)
      pinyinContentHits++
      if (rows.length >= 100) break
    }
    if (pinyinContentHits) console.log(`[search] pinyin_content_hits=${pinyinContentHits} total=${rows.length}`)

    if (!type || type === 'document') {
      const docCandidates = db.prepare(`
        SELECT r.* FROM resources r
        WHERE r.type = 'document'
        ORDER BY r.updated_at DESC
        LIMIT 200
      `).all() as Resource[]
      let fileHits = 0
      for (const row of docCandidates) {
        await yieldToEventLoop()
        if (cancelled()) return []
        if (seen.has(row.id)) continue
        const text = await readSearchableTextDocument(row.file_path)
        if (!text) continue
        if (!await matcher.matches(text.slice(0, 80_000), textNeedles)) continue
        rows.push(row)
        seen.add(row.id)
        fileHits++
        if (rows.length >= 100) break
      }
      if (fileHits) console.log(`[search] text_file_hits=${fileHits} total=${rows.length}`)
    }

    return cancelled() ? [] : attachResourceTags(rows)
  } finally {
    matcher.dispose()
  }
}

// ── 设置 ────────────────────────────────────────────────

export function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setSetting(key: string, value: string): void {
  getDb()
    .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    .run(key, value)
}

// ── 辅助 ────────────────────────────────────────────────

function attachTags(resource: Resource): Resource {
  const db = getDb()
  const sourceFilter = _showDirTags ? '' : `AND rt.source != 'dir'`
  const tags = db.prepare(`
    SELECT t.id, t.name, rt.source
    FROM tags t JOIN resource_tags rt ON t.id = rt.tag_id
    WHERE rt.resource_id = ? ${sourceFilter}
  `).all(resource.id) as Tag[]

  return { ...resource, tags }
}

function attachResourceTags(resources: Resource[]): Resource[] {
  const tags = new Map<string, Tag[]>()
  const sourceFilter = _showDirTags ? '' : `AND rt.source != 'dir'`
  for (let start = 0; start < resources.length; start += 200) {
    const ids = resources.slice(start, start + 200).map(resource => resource.id)
    const rows = getDb().prepare(`
      SELECT rt.resource_id, t.id, t.name, rt.source
      FROM tags t JOIN resource_tags rt ON t.id = rt.tag_id
      WHERE rt.resource_id IN (${ids.map(() => '?').join(',')}) ${sourceFilter}
      ORDER BY rt.resource_id, rt.tag_id
    `).all(...ids) as Array<Tag & { resource_id: string }>
    for (const { resource_id, ...tag } of rows) {
      if (!tags.has(resource_id)) tags.set(resource_id, [])
      tags.get(resource_id)!.push(tag as Tag)
    }
  }
  return resources.map(resource => ({ ...resource, tags: tags.get(resource.id) ?? [] }))
}

// ── Pin Board (Quick Panel) ──────────────────────────────────────────────────

export interface PinGroup {
  id: string; name: string; sort_order: number; collapsed: number; created_at: number
}

export function getQuickPanelResources(hidePrivate = false): Resource[] {
  const db = getDb()
  const priv = hidePrivate ? ' AND (is_private IS NULL OR is_private = 0)' : ''
  const rows = db.prepare(`SELECT * FROM resources WHERE in_quickpanel = 1${priv} ORDER BY pin_order ASC, added_at DESC`).all() as Resource[]
  return attachResourceTags(rows)
}

export function setQuickPanel(id: string, value: boolean): void {
  getDb().prepare(`UPDATE resources SET in_quickpanel = ? WHERE id = ?`).run(value ? 1 : 0, id)
}

export function batchSetQuickPanel(ids: string[], value: boolean): void {
  const db = getDb()
  const stmt = db.prepare(`UPDATE resources SET in_quickpanel = ? WHERE id = ?`)
  db.transaction(() => { for (const id of ids) stmt.run(value ? 1 : 0, id) })()
}

export function batchSetPinOrder(items: Array<{ id: string; order: number }>): void {
  const db = getDb()
  const stmt = db.prepare(`UPDATE resources SET pin_order = ? WHERE id = ?`)
  db.transaction(() => { for (const item of items) stmt.run(item.order, item.id) })()
}

export function getAllPinGroups(): PinGroup[] {
  return getDb().prepare(`SELECT * FROM pin_groups ORDER BY sort_order ASC, created_at ASC`).all() as PinGroup[]
}

export function createPinGroup(id: string, name: string, sortOrder: number): PinGroup {
  const now = Date.now()
  getDb().prepare(`INSERT INTO pin_groups (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)`).run(id, name, sortOrder, now)
  return { id, name, sort_order: sortOrder, collapsed: 0, created_at: now }
}

export function renamePinGroup(id: string, name: string): void {
  getDb().prepare(`UPDATE pin_groups SET name = ? WHERE id = ?`).run(name, id)
}

export function removePinGroup(id: string): void {
  const db = getDb()
  db.transaction(() => {
    db.prepare(`UPDATE resources SET pin_group_id = NULL WHERE pin_group_id = ?`).run(id)
    db.prepare(`DELETE FROM pin_groups WHERE id = ?`).run(id)
  })()
}

export function setPinGroupForResource(resourceId: string, groupId: string | null): void {
  getDb().prepare(`UPDATE resources SET pin_group_id = ? WHERE id = ?`).run(groupId, resourceId)
}

export function setPinGroupOrder(id: string, order: number): void {
  getDb().prepare(`UPDATE pin_groups SET sort_order = ? WHERE id = ?`).run(order, id)
}

export function setPinGroupCollapsed(id: string, collapsed: boolean): void {
  getDb().prepare(`UPDATE pin_groups SET collapsed = ? WHERE id = ?`).run(collapsed ? 1 : 0, id)
}
