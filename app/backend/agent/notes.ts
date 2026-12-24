import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'

export const revision = (value: string) => createHash('sha256').update(value).digest('hex')

export function noteDirectory(profile: string) {
  const root = join(profile, 'documents', 'notes')
  for (const dir of [dirname(root), root]) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('Unsafe note directory')
  }
  return root
}

export function savedNote(profile: string, path: string) {
  if (dirname(resolve(path)).toLowerCase() !== noteDirectory(profile).toLowerCase() ||
    extname(path).toLowerCase() !== '.aicnote' || path.slice(2).includes(':')) return
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 32 * 1024 * 1024 ||
      dirname(realpathSync.native(path)) !== realpathSync.native(noteDirectory(profile))) return
  const raw = readFileSync(path, 'utf8')
  const doc = JSON.parse(raw)
  if (doc?.version !== 1 || doc.type !== 'ai-cubby-note' || !Array.isArray(doc.blocks)) return
  const blocks: Array<{ id: string, type: 'text' | 'image', text?: string, alt?: string }> = doc.blocks
  if (!blocks.every(b => b?.type === 'image' || (b?.type === 'text' && typeof b.text === 'string'))) return
  const text = blocks.map(b => b.type === 'text' ? b.text : b.alt ?? '').join('\n')
  return { raw, doc, blocks, text, revision: revision(raw), hasImages: blocks.some(b => b.type === 'image') }
}
