import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import { getDb } from './db/index'
import { addManualResource, addTagToResource, createTag, getResourceById, getResourceByPath, getSetting, isIgnored, setSetting } from './db/queries'
import type { Resource } from './db/queries'
import type { BrowserBookmark } from './bookmarks-worker'

const DAY = 24 * 60 * 60 * 1000
let timer: ReturnType<typeof setTimeout> | undefined
let stopped = true
let active: Promise<{ added: number; existing: number; skipped: number }> | undefined
let controller: AbortController | undefined
let activeAutomatic = false
let onResources: (resources: Resource[]) => void = () => {}

function browserDirectories(chromeOnly: boolean): string[] {
  const local = process.env.LOCALAPPDATA
  const roaming = process.env.APPDATA
  const paths = local ? [join(local, 'Google', 'Chrome', 'User Data')] : []
  if (chromeOnly) return paths
  if (local) for (const parts of [
    ['Microsoft', 'Edge', 'User Data'], ['BraveSoftware', 'Brave-Browser', 'User Data'],
    ['Vivaldi', 'User Data'], ['360Chrome', 'Chrome', 'User Data'],
    ['360ChromeX', 'Chrome', 'User Data'], ['Tencent', 'QQBrowser', 'User Data'],
    ['CentBrowser', 'User Data'],
  ]) paths.push(join(local, ...parts))
  if (roaming) for (const parts of [
    ['Opera Software', 'Opera Stable'], ['360se6', 'User Data'], ['SogouExplorer', 'Webkit'],
  ]) paths.push(join(roaming, ...parts))
  return paths
}

function readBatches(consume: (bookmarks: BrowserBookmark[]) => Promise<void>, signal?: AbortSignal, chromeOnly = false): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Bookmark sync cancelled')); return }
    const worker = new Worker(join(__dirname, 'bookmarks-worker.js'), { workerData: { bases: browserDirectories(chromeOnly) } })
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', abort)
      void worker.terminate()
      if (error) reject(error)
      else resolve()
    }
    const abort = () => finish(new Error('Bookmark sync cancelled'))
    signal?.addEventListener('abort', abort, { once: true })
    worker.on('error', finish)
    worker.on('exit', () => { if (!settled) finish(new Error('Bookmark reader exited before completion')) })
    worker.on('message', async (message: { done?: boolean; failed?: boolean; bookmarks?: BrowserBookmark[] }) => {
      if (settled) return
      if (message.done) { finish(message.failed ? new Error('Some browser bookmarks could not be read') : undefined); return }
      try {
        await consume(message.bookmarks || [])
        if (!settled) worker.postMessage('next')
      } catch (error) { finish(error instanceof Error ? error : new Error(String(error))) }
    })
  })
}

export async function readBrowserBookmarksInBackground(chromeOnly = false): Promise<BrowserBookmark[]> {
  const bookmarks: BrowserBookmark[] = []
  await readBatches(async batch => { bookmarks.push(...batch) }, undefined, chromeOnly)
  return bookmarks
}

export function syncBrowserBookmarks(automatic = false): Promise<{ added: number; existing: number; skipped: number }> {
  if (!automatic && active && controller?.signal.aborted) {
    return active.catch(() => {}).then(() => syncBrowserBookmarks())
  }
  if (active) {
    if (!automatic) activeAutomatic = false
    return active
  }
  const abort = new AbortController()
  controller = abort
  activeAutomatic = automatic
  active = (async () => {
    const result = { added: 0, existing: 0, skipped: 0 }
    await readBatches(async bookmarks => {
      const changed: Resource[] = []
      try {
        for (const bookmark of bookmarks) {
          await delay(12, undefined, { signal: abort.signal })
          if (activeAutomatic && !automaticSyncEnabled()) throw new Error('Automatic bookmark sync disabled')
          if (isIgnored(bookmark.url)) { result.skipped++; continue }
          const resource = getDb().transaction(() => {
            const existing = getResourceByPath(bookmark.url)
            const entry = existing || addManualResource({ type: 'webpage', title: bookmark.name, file_path: bookmark.url }).resource
            if (existing) result.existing++
            else result.added++
            let updated = !existing
            for (const name of new Set(bookmark.folder.split('/').filter(Boolean))) {
              if (entry.tags?.some(tag => tag.name === name)) continue
              addTagToResource(entry.id, createTag(name).id, 'browser-import')
              updated = true
            }
            return updated ? getResourceById(entry.id) : null
          })()
          if (resource) changed.push(resource)
        }
      } finally {
        // Publish rows already committed before cancellation, without restoring stale rows.
        const current = changed.map(resource => getResourceById(resource.id)).filter((resource): resource is Resource => !!resource)
        if (current.length) onResources(current)
      }
    }, abort.signal)
    setSetting('browserBookmarksLastSyncAt', String(Date.now()))
    return result
  })().finally(() => { active = undefined; controller = undefined; activeAutomatic = false })
  return active
}

function schedule(ms: number) {
  if (stopped || getSetting('autoSyncBrowserBookmarks') === 'false') return
  clearTimeout(timer)
  timer = setTimeout(runDailySync, ms)
  timer.unref()
}

async function runDailySync() {
  if (stopped) return
  if (!automaticSyncEnabled()) {
    schedule(60_000)
    return
  }
  const now = Date.now()
  const last = Number(getSetting('browserBookmarksLastSyncAt') || 0)
  const remaining = Number.isFinite(last) && last <= now ? DAY - (now - last) : 0
  if (remaining > 0) { schedule(remaining); return }
  const pending = syncBrowserBookmarks(true)
  const signal = controller?.signal
  try {
    await pending
    if (signal?.aborted) return
    schedule(DAY)
  } catch (error) {
    if (signal?.aborted) return
    if (!stopped) console.warn('[Bookmarks] Background sync failed:', error instanceof Error ? error.message : String(error))
    schedule(automaticSyncEnabled() ? 60 * 60 * 1000 : 60_000)
  }
}

function automaticSyncEnabled(): boolean {
  return getSetting('autoSyncBrowserBookmarks') !== 'false'
    && getSetting('consent_given') === '1' && getSetting('monitorEnabled') !== 'false'
}

export function updateDailyBookmarkSync(): void {
  clearTimeout(timer)
  if (getSetting('autoSyncBrowserBookmarks') === 'false') {
    if (activeAutomatic) controller?.abort()
  } else {
    schedule(1000)
  }
}

export function startDailyBookmarkSync(callback: (resources: Resource[]) => void): void {
  if (!stopped) return
  stopped = false
  onResources = callback
  schedule(30_000)
}

export function stopDailyBookmarkSync(): void {
  stopped = true
  clearTimeout(timer)
  controller?.abort()
}
