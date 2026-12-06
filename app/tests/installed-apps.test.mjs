import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { promisify } from 'node:util'
import vm from 'node:vm'
import { transformSync } from 'esbuild'

const require = createRequire(import.meta.url)
function loadInventory({ rows = [], gui = async () => true, spawn = () => {}, env = {} } = {}) {
  const execFile = () => {}
  execFile[promisify.custom] = async () => ({ stdout: JSON.stringify(rows) })
  const module = { exports: {} }
  const mocks = {
    'node:child_process': { execFile, spawn },
    '../disk-scan': { isAutoImportBlockedFile: path => /[\\/]backend[\\/]/i.test(path), isGuiExe: gui },
    '../utils/fs-safe': { isUNC: path => path.startsWith('\\\\') },
  }
  vm.runInNewContext(transformSync(readFileSync(new URL('../backend/monitor/installed-apps.ts', import.meta.url), 'utf8'), {
    loader: 'ts', format: 'cjs',
  }).code, {
    module, exports: module.exports, Buffer, process: { platform: 'win32', env },
    require: name => mocks[name] ?? require(name),
  })
  return module.exports
}

test('installed entries deduplicate paths and preserve distinct parameterized shortcuts', () => {
  const { parseInstalledApps } = loadInventory()
  const apps = parseInstalledApps(JSON.stringify([
    { title: 'Harness', targetPath: 'D:/Apps/Harness.exe' },
    { title: 'Duplicate', targetPath: 'd:/apps/HARNESS.exe' },
    { title: 'First web app', targetPath: 'D:/Browser/browser.exe', arguments: '--app-id=one', shortcutPath: 'D:/Menu/One.lnk' },
    { title: 'Second web app', targetPath: 'D:/Browser/browser.exe', arguments: '--app-id=two', shortcutPath: 'D:/Menu/Two.lnk' },
  ]))
  assert.deepEqual(Array.from(apps, app => app.filePath), ['D:\\Apps\\Harness.exe', 'D:\\Menu\\One.lnk', 'D:\\Menu\\Two.lnk'])
  assert.equal(apps[1].targetPath, 'D:\\Browser\\browser.exe')
})

test('invalid identities, missing shortcut arguments and background components are rejected', () => {
  const { parseInstalledApps } = loadInventory()
  const paths = ['relative.exe', '//server/share/app.exe', 'D:/Apps/update.exe', 'D:/Apps/backend/claude.exe']
  const rows = paths.map(targetPath => ({ title: 'Reject', targetPath }))
  rows.push({ title: 'Lost arguments', targetPath: 'D:/Apps/app.exe', arguments: '--special' })
  rows.push({ title: 'Invalid shortcut', targetPath: 'D:/Apps/app.exe', arguments: '--special', shortcutPath: 'relative.lnk' })
  rows.push({ title: 'Invalid ID', targetPath: 'D:/Apps/app.exe', appId: 'Package_pub!App & calc' })
  assert.equal(parseInstalledApps(JSON.stringify(rows)).length, 0)
  assert.throws(() => parseInstalledApps('{}'), /Invalid installed-application inventory/)
})

test('discovery accepts registered package entries but rejects ordinary console executables', async () => {
  const checked = []
  const inventory = loadInventory({
    rows: [
      { title: 'Claude', targetPath: 'C:/Program Files/WindowsApps/Claude_2.0.0.0_x64__pub/app/Claude.exe', appId: 'Claude_pub!Claude' },
      { title: 'Harness', targetPath: 'D:/Apps/Harness.exe' },
      { title: 'CLI', targetPath: 'D:/Apps/cli.exe' },
      { title: 'Unregistered package helper', targetPath: 'D:/WindowsApps/Claude_2.0.0.0_x64__pub/helpers/helper.exe' },
      { title: 'AI-Cubby', targetPath: 'D:/Apps/AI-Cubby.exe' },
    ],
    env: { LAUNCHER_EXE: 'd:\\apps\\AI-Cubby.exe' },
    gui: async path => { checked.push(path); return !path.endsWith('cli.exe') },
  })
  const apps = await inventory.discoverInstalledApps()
  assert.deepEqual(Array.from(apps, app => app.title), ['Claude', 'Harness'])
  assert.equal(checked.length, 2, 'protected package EXEs need not be read')
})

test('ignoring a package survives version changes without excluding another package or helper', () => {
  const { isIgnoredPackage } = loadInventory()
  const app = { appId: 'Claude_pub!Claude', targetPath: 'D:/WindowsApps/Claude_2.0.0.0_x64__pub/app/Claude.exe' }
  assert.equal(isIgnoredPackage(app, ['C:/Program Files/WindowsApps/Claude_1.0.0.0_x64__pub/app/Claude.exe']), true)
  for (const path of [
    'C:/WindowsApps/Claude_Other_1.0.0.0_x64__pub/app/Claude.exe',
    'C:/WindowsApps/Claude_1.0.0.0_x64__other/app/Claude.exe',
    'C:/WindowsApps/Claude_1.0.0.0_x64__pub/helpers/Claude.exe',
    'C:/Users/user/AppData/Local/Packages/Claude_pub/LocalCache/claude.exe',
  ]) assert.equal(isIgnoredPackage(app, [path]), false, path)
})

test('registered launch passes a validated ID as one argument without a command shell', async () => {
  const calls = []
  let unreferenced = false
  const { launchRegisteredApp } = loadInventory({ spawn: (...args) => {
    calls.push(args)
    const child = new EventEmitter()
    child.unref = () => { unreferenced = true }
    queueMicrotask(() => child.emit('spawn'))
    return child
  } })
  await launchRegisteredApp('Claude_pub!Claude')
  assert.equal(calls[0][0], 'explorer.exe')
  assert.deepEqual(Array.from(calls[0][1]), ['shell:AppsFolder\\Claude_pub!Claude'])
  assert.equal(calls[0][2].windowsHide, true)
  assert.equal(unreferenced, true)
  await assert.rejects(launchRegisteredApp('Claude_pub!Claude & calc'), /Invalid Windows application ID/)
  assert.equal(calls.length, 1)
})
