import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import type { z } from 'zod'
import { getDb, dataDir } from '../db/index'
import {
  addManualResource, addTagToResource, createTag, getResourceById, getResourceByPath,
  removeTagFromResource, setQuickPanel, updateResource, type Resource
} from '../db/queries'
import {
  createEmptyManagedNote, resolveDroppedPaths, sanitizeDocumentTitle, uniqueDocumentPath,
  updateManagedNoteSearchContent
} from '../ipc/index'
import { normalized, prepareVisibility, writeSchemas } from './library'
import { noteDirectory, revision, savedNote } from './notes'
import { accessible, atIndex, fail, Rejected, restore, trash } from './trash'

type Request<K extends keyof typeof writeSchemas> = z.infer<typeof writeSchemas[K]>

function writablePath(path: string) {
  if (!getDb().prepare('SELECT agent_visible(?)').pluck().get(path)) fail('NOT_FOUND')
}

function tag(id: string, add: string[] = [], remove: string[] = []) {
  if (remove.some(name => add.includes(name))) fail('INVALID_ARGUMENTS')
  const current = getResourceById(id)!
  for (const t of current.tags ?? []) if (remove.includes(t.name)) removeTagFromResource(id, t.id)
  for (const name of new Set(add)) addTagToResource(id, createTag(name).id)
}

function add(input: Request<'add-resource'>) {
  let path: string, title: string, type: string
  if (/^https?:\/\//i.test(input.path)) {
    let url: URL
    try { url = new URL(input.path) } catch { return fail('INVALID_PATH') }
    if (url.username || url.password || input.type) fail('INVALID_PATH')
    path = url.href
    title = input.title ?? url.hostname
    type = 'webpage'
  } else {
    if (!/^[a-z]:[\\/]/i.test(input.path) || input.path.slice(2).includes(':')) fail('INVALID_PATH')
    const target = resolve(input.path)
    writablePath(target)
    const stat = lstatSync(target, { throwIfNoEntry: false })
    if (!stat || !(stat.isFile() || stat.isDirectory()) || stat.isSymbolicLink()) fail('INVALID_PATH')
    path = realpathSync.native(target)
    if (!/^[a-z]:\\/i.test(path) || normalized(path) !== normalized(target) ||
        ['.aicnote', '.lnk'].includes(extname(path).toLowerCase())) fail('INVALID_PATH')
    const [info] = resolveDroppedPaths([path])
    if (!info?.title || (input.type && info.type === 'folder')) fail('INVALID_PATH')
    type = input.type ?? info.type
    title = input.title ?? info.title
  }
  writablePath(path)
  if (getResourceByPath(path) || getDb().prepare('SELECT 1 FROM agent_trash WHERE path_key=?').get(path.toLowerCase())) {
    fail('ALREADY_EXISTS_OR_UNAVAILABLE')
  }
  const item = addManualResource({ type, title, file_path: path, note: input.description })
  // Do not let the normal moved-file heuristic change an unrelated missing record.
  if (item.existed) fail('ALREADY_EXISTS_OR_UNAVAILABLE')
  tag(item.resource.id, input.tags)
  return { id: item.resource.id }
}

function update(input: Request<'update-resource'>, editing: Set<string>) {
  const item = accessible(input.id, editing)
  if (item.revision !== input.revision) fail('CONFLICT')
  const patch: Partial<Resource> = {}
  if (input.title !== undefined) patch.title = input.title
  if (input.description !== undefined) patch.note = input.description
  if (input.pinned !== undefined) patch.pinned = Number(input.pinned)
  if (input.type !== undefined) {
    if (item.managedNote || ['webpage', 'folder'].includes(item.type)) fail('INVALID_CATEGORY')
    patch.type = input.type
  }
  if (!Object.keys(patch).length && !input.addTags?.length && !input.removeTags?.length && input.quickPanel === undefined) fail('INVALID_ARGUMENTS')
  updateResource(input.id, { ...patch, user_modified: 1 })
  if (input.quickPanel !== undefined) setQuickPanel(input.id, input.quickPanel)
  tag(input.id, input.addTags, input.removeTags)
  return { id: input.id }
}

function saveAtomic(path: string, raw: string) {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, raw, { flag: 'wx' })
  try { renameSync(temp, path) } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

type Undo = (fn: () => void, bytes?: number) => void

function createNote(input: Request<'create-note'>, rollback: Undo) {
  const dir = noteDirectory(dataDir)
  writablePath(dir)
  mkdirSync(dir, { recursive: true })
  const stem = sanitizeDocumentTitle(input.title, 'Note')
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) fail('INVALID_TITLE')
  const path = uniqueDocumentPath(dir, stem, '.aicnote')
  writablePath(path)
  const doc = createEmptyManagedNote(input.title, input.text)
  const raw = JSON.stringify(doc, null, 2)
  writeFileSync(path, raw, { flag: 'wx' })
  rollback(() => unlinkSync(path))
  const created = addManualResource({
    title: input.title, type: 'document', file_path: path, skipDirTags: true,
    meta: JSON.stringify({ created_by: 'ai-cubby', document_kind: 'note', managed_note: true, dir_tag_exempt: true, internal_note_version: 1 })
  })
  if (created.existed) fail('ALREADY_EXISTS_OR_UNAVAILABLE')
  const id = created.resource.id
  updateManagedNoteSearchContent(id, doc)
  tag(id, input.tags)
  return { id, revision: revision(raw) }
}

function editNote(input: Request<'edit-note'>, editing: Set<string>, rollback: Undo) {
  const entry = accessible(input.id, editing)
  if (!entry.managedNote || !entry.path) fail('NOT_FOUND')
  const saved = savedNote(dataDir, entry.path)
  if (!saved) fail('NOT_FOUND')
  if (saved.revision !== input.revision) fail('CONFLICT')
  const { doc, blocks } = saved
  if ((input.mode === 'replace-text') !== (input.find !== undefined)) fail('INVALID_ARGUMENTS')
  if (input.mode === 'replace-text') {
    const find = input.find!
    const matches = blocks.filter(b => b.type === 'text' && b.text!.includes(find))
    if (matches.length !== 1) fail('MATCH_NOT_UNIQUE')
    const block = matches[0]
    if (block.text!.indexOf(find) !== block.text!.lastIndexOf(find)) fail('MATCH_NOT_UNIQUE')
    block.text = block.text!.replace(find, () => input.text)
  } else if (input.mode === 'replace') {
    if (saved.hasImages) fail('HAS_IMAGES')
    doc.blocks = [{ id: randomUUID(), type: 'text', text: input.text }]
  } else {
    if (!input.text) fail('INVALID_ARGUMENTS')
    const last = blocks[blocks.length - 1]
    if (last?.type === 'text') last.text += input.text
    else blocks.push({ id: randomUUID(), type: 'text', text: input.text })
  }
  doc.title = entry.title
  doc.updatedAt = Date.now()
  const raw = JSON.stringify(doc, null, 2)
  if (Buffer.byteLength(raw) > 32 * 1024 * 1024) fail('TOO_LARGE')
  const path = entry.path
  let replaced = false
  rollback(() => { if (replaced) saveAtomic(path, saved.raw) }, Buffer.byteLength(saved.raw))
  saveAtomic(path, raw)
  replaced = true
  updateResource(input.id, { file_size: Buffer.byteLength(raw) })
  updateManagedNoteSearchContent(input.id, doc)
  return { id: input.id, revision: revision(raw) }
}

// Desktop-only. The agent process never opens a writable database. All fields
// are checked again here, regardless of the client or the advertised MCP schema.
type Single = { id: string, revision?: string }
type Response = Single | { results: Single[] } | ReturnType<typeof trash> | ReturnType<typeof restore> |
  { error: string, failedIndex?: number }

export function write(action: string, args: unknown, editing: Set<string>, allowDelete: boolean): Response {
  const db = getDb()
  const undo: Array<() => void> = []
  let undoBytes = 0
  const rollback: Undo = (fn, bytes = 0) => {
    undoBytes += bytes
    if (undoBytes > 64 * 1024 * 1024) fail('TOO_LARGE')
    undo.push(fn)
  }
  function apply(op: Request<'batch-write'>['operations'][number]): Single {
    switch (op.action) {
      case 'create-note': return createNote(op, rollback)
      case 'edit-note': return editNote(op, editing, rollback)
      case 'add-resource': return add(op)
      case 'update-resource': return update(op, editing)
    }
  }
  try {
    prepareVisibility(db)
    return db.transaction(() => {
      if (action === 'delete') {
        if (!allowDelete) fail('DELETE_DISABLED')
        const request = writeSchemas.delete.parse(args)
        return trash(request.ids, request.confirm, editing)
      }
      if (action === 'restore') return restore(writeSchemas.restore.parse(args).trashIds)
      if (action === 'batch-write') {
        const { operations } = writeSchemas[action].parse(args)
        return { results: operations.map((op, i) => atIndex(i, () => apply(op))) }
      }
      if (!args || typeof args !== 'object' || 'action' in args) fail('INVALID_ARGUMENTS')
      return apply(writeSchemas['batch-write'].shape.operations.element.parse({ ...args, action }))
    }).immediate()
  } catch (error) {
    let failed = false
    for (const restoreFile of undo.reverse()) {
      try { restoreFile() } catch { failed = true }
    }
    if (failed) return { error: 'CHECK_RESULT' }
    return error instanceof Rejected ? { error: error.message, failedIndex: error.failedIndex } : { error: 'WRITE_FAILED' }
  }
}
