import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import vm from 'node:vm'
import { transformSync } from 'esbuild'

const require = createRequire(import.meta.url)
function load(path, mocks = {}, globals = {}) {
  const module = { exports: {} }
  const source = transformSync(readFileSync(new URL(path, import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code
  vm.runInNewContext(source, {
    module, exports: module.exports, process: { env: { LOCALAPPDATA: 'C:/local', APPDATA: 'C:/roaming' } },
    __dirname: 'C:/worker', URL, AbortController, console, setTimeout, clearTimeout,
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), ...globals,
  })
  return module.exports
}

test('browser reader supports root/profile layouts, filters unsafe URLs, and preserves folder paths', () => {
  const { readBrowserBookmarks } = load('../backend/bookmarks-worker.ts', { 'node:worker_threads': { parentPort: null } })
  const root = mkdtempSync(join(tmpdir(), 'ai-cubby-bookmarks-'))
  const profile = join(root, 'Default')
  mkdirSync(profile)
  const data = { roots: { bookmark_bar: { name: 'Bookmarks', children: [
    { type: 'folder', name: 'Work', children: [
      { type: 'url', name: 'Reference', url: 'https://example.com/reference' },
      { type: 'url', url: 'https://example.com/unnamed' },
      { type: 'url', name: 'Unsafe', url: 'javascript:alert(1)' },
      { type: 'url', name: 'Invalid', url: 'not-a-url' },
    ] },
  ] } } }
  writeFileSync(join(profile, 'Bookmarks'), JSON.stringify(data))
  const bookmarks = readBrowserBookmarks(root)
  assert.equal(bookmarks.length, 2)
  assert.equal(bookmarks[0].folder, 'Bookmarks/Work')
  assert.equal(bookmarks[1].name, 'example.com')
  writeFileSync(join(root, 'Bookmarks'), JSON.stringify(data))
  assert.equal(readBrowserBookmarks(root).length, 2, 'root-level browsers must not double-import the Default profile')
  assert.equal(readBrowserBookmarks(join(root, 'missing')).length, 0)
  writeFileSync(join(root, 'Bookmarks'), 'invalid json')
  assert.equal(readBrowserBookmarks(root).length, 2, 'a damaged root file can fall back to a valid profile')
  writeFileSync(join(profile, 'Bookmarks'), 'invalid json')
  assert.throws(() => readBrowserBookmarks(root), /could not be read/)
})

test('worker deduplicates URLs and waits for acknowledgement between small batches', () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-cubby-bookmark-batches-'))
  const damaged = mkdtempSync(join(tmpdir(), 'ai-cubby-damaged-bookmarks-'))
  writeFileSync(join(damaged, 'Bookmarks'), 'invalid json')
  writeFileSync(join(root, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: {
    children: Array.from({ length: 120 }, (_, i) => ({ type: 'url', name: `Link ${i}`, url: `https://example.com/${i}` })),
  } } }))
  const messages = []
  const port = new EventEmitter()
  port.postMessage = message => messages.push(message)
  port.close = () => { port.closed = true }
  load('../backend/bookmarks-worker.ts', { 'node:worker_threads': { parentPort: port, workerData: { bases: [damaged, root, root] } } })
  assert.equal(messages.length, 1)
  assert.equal(messages[0].bookmarks.length, 50)
  port.emit('message', 'next')
  assert.equal(messages[1].bookmarks.length, 50)
  port.emit('message', 'next')
  assert.equal(messages[2].bookmarks.length, 20)
  assert.equal(port.closed, undefined)
  port.emit('message', 'next')
  assert.equal(messages[3].done, true)
  assert.equal(messages[3].failed, true, 'a damaged browser must not discard the readable browser data')
  assert.equal(port.closed, true)
})

function syncFixture() {
  const settings = new Map([['consent_given', '1']])
  const resources = new Map([['https://example.com/saved', {
    id: 'saved', type: 'webpage', title: 'My custom name', file_path: 'https://example.com/saved',
    open_count: 7, tags: [{ id: 1, name: 'Manual', source: 'manual' }],
  }]])
  const timers = []
  const workers = []
  let now = 1_800_000_000_000
  let hold = false
  let failure = false
  let beforeAdd = () => {}
  const bookmarks = [
    { name: 'Browser name', url: 'https://example.com/saved', folder: 'Work' },
    { name: 'New', url: 'https://example.com/new', folder: 'Work/Reference' },
    { name: 'Ignored', url: 'https://example.com/ignored', folder: 'Work' },
  ]
  class Reader extends EventEmitter {
    constructor() {
      super()
      workers.push(this)
      queueMicrotask(() => {
        if (failure) this.emit('error', new Error('fixture reader failure'))
        else if (!hold) this.emit('message', { bookmarks })
      })
    }
    postMessage() { queueMicrotask(() => this.emit('message', { done: true })) }
    terminate() { this.terminated = true; return Promise.resolve(0) }
  }
  const byId = id => [...resources.values()].find(resource => resource.id === id)
  const clone = value => value ? structuredClone(value) : null
  const module = load('../backend/bookmark-sync.ts', {
    'node:worker_threads': { Worker: Reader },
    'node:timers/promises': { setTimeout: (_ms, value, options) => delay(0, value, options) },
    './db/index': { getDb: () => ({ transaction: callback => callback }) },
    './db/queries': {
      getSetting: key => settings.get(key), setSetting: (key, value) => settings.set(key, value),
      getResourceByPath: url => clone(resources.get(url)), getResourceById: id => clone(byId(id)),
      isIgnored: url => url.endsWith('/ignored'),
      addManualResource: value => {
        beforeAdd()
        const resource = { ...value, id: 'new', open_count: 0, tags: [] }
        resources.set(value.file_path, resource)
        return { resource: clone(resource), existed: false }
      },
      createTag: name => ({ id: name === 'Work' ? 2 : 3 }),
      addTagToResource: (id, tagId, source) => byId(id).tags.push({ id: tagId, name: tagId === 2 ? 'Work' : 'Reference', source }),
    },
  }, {
    Date: { now: () => now },
    setTimeout: (callback, ms) => {
      const timer = { callback, ms, unref() {} }
      timers.push(timer)
      return timer
    },
    clearTimeout: timer => { if (timer) timer.cancelled = true },
  })
  return { module, settings, resources, workers, timers, setNow: value => { now = value },
    hold: value => { hold = value }, fail: value => { failure = value }, beforeAdd: callback => { beforeAdd = callback } }
}

test('sync is single-flight, incremental, preserves edits/usage, and publishes only changed rows', async () => {
  const fixture = syncFixture()
  const batches = []
  fixture.module.startDailyBookmarkSync(rows => batches.push(rows))
  try {
    const first = fixture.module.syncBrowserBookmarks()
    assert.equal(fixture.module.syncBrowserBookmarks(), first)
    const result = await first
    assert.equal(result.added, 1)
    assert.equal(result.existing, 1)
    assert.equal(result.skipped, 1)
    const saved = fixture.resources.get('https://example.com/saved')
    assert.equal(saved.title, 'My custom name')
    assert.equal(saved.open_count, 7)
    assert.equal(saved.tags[0].source, 'manual')
    assert.equal(batches[0].length, 2)
    const again = await fixture.module.syncBrowserBookmarks()
    assert.equal(again.added, 0)
    assert.equal(batches.length, 1, 'unchanged bookmarks must not trigger a library refresh')
    assert.ok(fixture.settings.get('browserBookmarksLastSyncAt'))
    assert.ok(fixture.workers.every(worker => worker.terminated))
  } finally { fixture.module.stopDailyBookmarkSync() }
})

test('daily scheduling survives restart timestamps and respects consent/capture settings', async () => {
  const fixture = syncFixture()
  const day = 24 * 60 * 60 * 1000
  fixture.module.startDailyBookmarkSync(() => {})
  try {
    assert.equal(fixture.timers.at(-1).ms, 30_000)
    await fixture.timers.at(-1).callback()
    assert.equal(fixture.workers.length, 1)
    assert.equal(fixture.timers.at(-1).ms, day)
    fixture.module.stopDailyBookmarkSync()
    fixture.setNow(Number(fixture.settings.get('browserBookmarksLastSyncAt')) + day / 2)
    fixture.module.startDailyBookmarkSync(() => {})
    await fixture.timers.at(-1).callback()
    assert.equal(fixture.workers.length, 1)
    assert.equal(fixture.timers.at(-1).ms, day / 2)
    fixture.settings.set('monitorEnabled', 'false')
    await fixture.timers.at(-1).callback()
    assert.equal(fixture.workers.length, 1)
    assert.equal(fixture.timers.at(-1).ms, 60_000)
    fixture.settings.delete('monitorEnabled')
    fixture.settings.delete('consent_given')
    await fixture.timers.at(-1).callback()
    assert.equal(fixture.workers.length, 1)
  } finally { fixture.module.stopDailyBookmarkSync() }
})

test('a resource removed during import is not sent back in a stale batch', async () => {
  const fixture = syncFixture()
  const batches = []
  fixture.beforeAdd(() => fixture.resources.delete('https://example.com/saved'))
  fixture.module.startDailyBookmarkSync(rows => batches.push(rows))
  try {
    await fixture.module.syncBrowserBookmarks()
    assert.equal(batches[0].some(resource => resource.id === 'saved'), false)
    assert.equal(batches[0].some(resource => resource.id === 'new'), true)
  } finally { fixture.module.stopDailyBookmarkSync() }
})

test('the bookmark switch cancels automatic work but allows manual import and persists across startup', async () => {
  const { module, settings, resources, timers, workers, hold } = syncFixture()
  const batches = []
  const start = () => module.startDailyBookmarkSync(rows => batches.push(rows))
  settings.set('autoSyncBrowserBookmarks', 'false')
  start()
  try {
    assert.equal(timers.length, 0)
    assert.equal(workers.length, 0)
    settings.set('autoSyncBrowserBookmarks', 'true')
    module.updateDailyBookmarkSync()
    hold(true)
    const automatic = timers.at(-1).callback()
    assert.equal(workers.length, 1)
    settings.set('autoSyncBrowserBookmarks', 'false')
    module.updateDailyBookmarkSync()
    assert.equal(workers[0].terminated, true)
    hold(false)
    const manual = module.syncBrowserBookmarks()
    await automatic
    assert.equal(settings.has('browserBookmarksLastSyncAt'), false)
    assert.equal((await manual).added, 1)
    assert.equal(timers.length, 1, 'cancellation must not restart the background timer')
    assert.equal(resources.size, 2)
    assert.equal(batches.length, 1)
    module.stopDailyBookmarkSync()
    start()
    assert.equal(timers.length, 1, 'restart must respect the stored opt-out')
  } finally { module.stopDailyBookmarkSync() }
})

test('reader failure and quit cancellation never mark a partial sync as successful', async () => {
  const fixture = syncFixture()
  fixture.fail(true)
  await assert.rejects(fixture.module.syncBrowserBookmarks(), /fixture reader failure/)
  assert.equal(fixture.settings.has('browserBookmarksLastSyncAt'), false)
  fixture.fail(false)
  fixture.hold(true)
  const pending = fixture.module.syncBrowserBookmarks()
  fixture.module.stopDailyBookmarkSync()
  await assert.rejects(pending, /cancelled/)
  assert.equal(fixture.settings.has('browserBookmarksLastSyncAt'), false)
  assert.ok(fixture.workers.every(worker => worker.terminated))
})
