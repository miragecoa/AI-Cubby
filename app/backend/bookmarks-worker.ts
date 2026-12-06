import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'

export interface BrowserBookmark { name: string; url: string; folder: string }

function flatten(node: any, parent: string, out: BrowserBookmark[]): void {
  if (!node) return
  if (node.type === 'url' && typeof node.url === 'string') {
    try {
      const url = new URL(node.url)
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        out.push({ name: typeof node.name === 'string' && node.name ? node.name : url.hostname, url: node.url, folder: parent })
      }
    } catch { /* ignore malformed browser records */ }
    return
  }
  const name = typeof node.name === 'string' ? node.name : ''
  const folder = parent ? `${parent}/${name}` : name
  if (Array.isArray(node.children)) for (const child of node.children) flatten(child, folder, out)
}

export function readBrowserBookmarks(baseDir: string): BrowserBookmark[] {
  if (!existsSync(baseDir)) return []
  const profiles = ['']
  const entries = readdirSync(baseDir)
  profiles.push('Default', ...entries.filter(name => name.startsWith('Profile ')))
  let failure: unknown
  let readable = false
  for (const profile of profiles) {
    const path = join(baseDir, profile, 'Bookmarks')
    if (!existsSync(path)) continue
    try {
      const { roots = {} } = JSON.parse(readFileSync(path, 'utf8'))
      const bookmarks: BrowserBookmark[] = []
      for (const key of ['bookmark_bar', 'other', 'synced']) flatten(roots[key], '', bookmarks)
      readable = true
      if (bookmarks.length) return bookmarks
    } catch (error) { failure = error }
  }
  if (failure && !readable) throw new Error('Browser bookmarks could not be read')
  return []
}

if (parentPort) {
  const port = parentPort
  const seen = new Set<string>()
  const bookmarks: BrowserBookmark[] = []
  let failed = false
  for (const base of workerData.bases as string[]) {
    try {
      for (const bookmark of readBrowserBookmarks(base)) {
        if (!seen.has(bookmark.url)) {
          seen.add(bookmark.url)
          bookmarks.push(bookmark)
        }
      }
    } catch { failed = true }
  }
  let offset = 0
  const next = () => {
    if (offset >= bookmarks.length) {
      port.postMessage({ done: true, failed })
      port.close()
      return
    }
    port.postMessage({ bookmarks: bookmarks.slice(offset, offset + 50) })
    offset += 50
  }
  // Wait for the consumer so a large library cannot flood the main process.
  port.on('message', next)
  next()
}
