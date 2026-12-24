import { app, BrowserWindow, ipcMain, shell, Menu, Tray, nativeImage, NativeImage, protocol, globalShortcut, screen, dialog, clipboard, systemPreferences, webContents, Notification } from 'electron'
import { join, dirname, extname, basename } from 'path'
import { createHash } from 'crypto'
import { deflateSync } from 'zlib'
import { existsSync, createReadStream, statSync, copyFileSync, unlinkSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'fs'
import { writeFile } from 'fs/promises'
import { startDailyBookmarkSync, stopDailyBookmarkSync } from './bookmark-sync'
// import { pathToFileURL } from './utils/fs-safe'
import { execFile } from 'child_process'

// Windows 终端默认使用 GBK 编码，切换到 UTF-8 (65001) 让中文日志正常显示
if (process.platform === 'win32') {
  execFile('cmd.exe', ['/c', 'chcp', '65001'], { windowsHide: true }, () => { })
}


// ── 全局异常捕获 ─────────────────────────────────────────────
// Electron 28+ 的 net.fetch 有一个已知 bug (undici): 当网络重置或连接失败时（状态码为 0），
// 它内部会抛出 RangeError: init["status"] must be in the range of 200 to 599...
// 这个错误有时会逃逸 Promise 的 catch 而导致主进程弹出报错对话框。这里全局捕获并屏蔽它。
process.on('uncaughtException', (err: any) => {
  if (err?.message?.includes('range of 200 to 599')) {
    console.warn('[UncaughtException] 捕获并屏蔽了 Electron net.fetch 内部状态码越界 bug:', err.message)
    return
  }
  // 其他严重错误可以打印到控制台，但在生产环境下我们尽量不直接让程序崩溃
  console.error('[UncaughtException] 主进程捕获到未处理异常:', err)
})

// 必须在 app ready 之前声明自定义 scheme（用于本地文件预览）
protocol.registerSchemesAsPrivileged([
  { scheme: 'local', privileges: { secure: true, standard: true, supportFetchAPI: true, stream: true } }
])
import { initDatabase, getDb, clipboardAddItem, clipboardGetItem, clipboardTogglePin, clipboardCleanup, dataDir } from './db/index'
import { getSetting, setSetting, addManualResource, getResourceById, runDirTagMigration, setShowDirTags, cleanupDirTagsForManagedNotes } from './db/queries'
import { ensureProfiles, getProfileDir, loadManifest, getProfileDataLocation } from './db/profiles'
import { registerIpcHandlers, resolveDroppedPaths, setOnLanguageChange } from './ipc/index'
import { startMonitor, stopMonitor, flushRunningSessions } from './monitor/recent-files'
import type { RunningEvent } from './monitor/recent-files'
import { checkResourceHealth, relocateMissingResources } from './monitor/resource-health'
import { initAutoUpdater } from './updater'
import { initHeartbeat, flushAndStop, incShortcutMain, incShortcutClip, incWakeCount, incDrawerWake } from './heartbeat'
import { initAiManager, enableAi, disableAi, getAiStatus, isModelInstalled, semanticSearch, queueResourceContent, onStatusChange, onProgress, forceReindex, pauseIndex, resumeIndex, isIndexPaused } from './ai/ai-manager'
import { refreshAccountStatus } from './account'
import { processPendingSearchJudgments } from './search-learning'
import { ShortcutManager, SHORTCUT_IDS, type ShortcutId } from './hotkeys/shortcut-manager'
import { WindowsShortcutHook } from './hotkeys/windows-hook'
import { MainWindowState, initialWindowBounds } from './main-window-state'
import { agentHome } from './agent/connection'
import { createAgentSettings } from './agent/install'
import { createWriter } from './agent/bridge'
import { version as desktopVersion } from '../package.json'
import type { AgentAction } from '../shared/agent'

let mainWindow: BrowserWindow | null = null
let mainWindowState: MainWindowState | null = null
let masonryWindow: BrowserWindow | null = null
let drawerWindow: BrowserWindow | null = null
let clipboardWindow: BrowserWindow | null = null

let drawerSettingsWindow: BrowserWindow | null = null
let dropImportWindow: BrowserWindow | null = null
let iconPickerWindow: BrowserWindow | null = null

// ── 剪贴板监听状态 ─────────────────────────────────────────────
let clipboardImgDir = ''
let _lastClipText = ''
let _lastClipImgHash = ''   // SHA256 of last seen image PNG buffer
let _clipboardPollTimer: ReturnType<typeof setInterval> | null = null

// ── 快捷键跟踪（避免 unregisterAll 误杀其他快捷键） ──────────────
const shortcutSettings: Record<ShortcutId, string> = { wake: 'hotkeyWake', clipboard: 'hotkeyClipboard', pinboard: 'hotkeyPinboard' }
const shortcutHook = new WindowsShortcutHook(id => shortcuts.trigger(id))
const shortcuts = new ShortcutManager(globalShortcut, shortcutHook, {
  wake: () => {
    if (!mainWindow) return
    if (mainWindow.isVisible() && mainWindow.isFocused()) hideMainToDrawer()
    else {
      incShortcutMain()
      incWakeCount()
      showMainWindow('wake-shortcut')
      mainWindow.webContents.send('window:wake')
    }
  },
  clipboard: toggleClipboardWindow,
  pinboard: () => {
    if (!mainWindow) return
    if (mainWindow.isVisible() && mainWindow.isFocused()) hideMainToDrawer()
    else showMainWindow('pinboard')
  },
}, (id, state) => {
  setSetting(shortcutSettings[id], state.accelerator)
  setSetting(`${shortcutSettings[id]}Takeover`, String(state.takeover))
})
let dropImportItems: Array<{ type: string; title: string; file_path: string; meta?: string }> = []
let masonryPaths: Array<{ path: string; title: string }> = []
let tray: Tray | null = null
let willQuit = false
const isSmokeTest = process.env.AI_CUBBY_SMOKE === '1'
if (!app.isPackaged) {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8'))
    if (pkg?.version) app.setVersion(pkg.version)
  } catch { /* best effort for dev and visual smoke runs */ }
}
// 开机自启时 Windows 会传入 --hidden，此时不弹窗口
const launchedHidden = process.argv.includes('--hidden')

function showMainWindow(reason = 'user'): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.setSkipTaskbar(false)
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  try { mainWindow.moveTop() } catch { /* noop */ }
  drawerWindow?.hide()
  if (reason === 'pinboard') mainWindow.webContents.send('window:openPinboard')
}

function hideMainToDrawer(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.hide()
  mainWindow.setSkipTaskbar(true)
  if (getSetting('drawerVisible') !== 'false') drawerWindow?.show()
}

// 点击 X 时隐藏到托盘，而非退出
app.on('before-quit', (event) => {
  if (willQuit) return  // 已经在退出流程中（由下方 app.quit() 触发的第二次调用）
  event.preventDefault()
  willQuit = true
  shortcuts.dispose()
  stopDailyBookmarkSync()
  stopMonitor()
  flushRunningSessions()
  // 退出前同步保存窗口位置/大小，防止防抖定时器来不及触发
  mainWindowState?.save()
  // 显式释放所有全局快捷键，确保 Win+V 等在进程退出后还给系统
  if (app.isReady()) globalShortcut.unregisterAll()
  // 发送最后一次 heartbeat，完成后真正退出
  flushAndStop().finally(() => app.quit())
})

/** 用 Node 内置 zlib 生成合法 PNG buffer（无外部依赖） */
function makeSolidPng(r: number, g: number, b: number, size = 16): Buffer {
  // 每行：1 字节 filter(=0) + size×3 字节 RGB
  const raw = Buffer.alloc(size * (1 + size * 3), 0)
  for (let y = 0; y < size; y++) {
    const off = y * (1 + size * 3)
    for (let x = 0; x < size; x++) {
      raw[off + 1 + x * 3 + 0] = r
      raw[off + 1 + x * 3 + 1] = g
      raw[off + 1 + x * 3 + 2] = b
    }
  }
  const compressed = deflateSync(raw)

  // CRC32 table-driven
  const crc32 = (data: Buffer): number => {
    let crc = 0xFFFFFFFF
    for (const byte of data) {
      crc ^= byte
      for (let k = 0; k < 8; k++) {
        crc = crc & 1 ? (crc >>> 1) ^ 0xEDB88320 : crc >>> 1
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0
  }

  const makeChunk = (type: string, data: Buffer): Buffer => {
    const lenBuf = Buffer.alloc(4)
    lenBuf.writeUInt32BE(data.length)
    const typeBuf = Buffer.from(type)
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8  // bit depth
  ihdr[9] = 2  // color type: RGB

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // PNG signature
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ])
}

let fileIcon: NativeImage | null | undefined = undefined  // undefined = not yet checked

// ── Smart theme helpers ──────────────────────────────────────────────────────

interface SmartThemeData {
  // Windows accent color — when WE "修改Windows配色" is on, this IS the dominant wallpaper color
  accentColor: string
}

function getSmartThemeData(): SmartThemeData {
  const rawAccent = systemPreferences.getAccentColor?.() ?? null
  const accentColor = rawAccent ? `#${rawAccent.slice(0, 6)}` : '#6366F1'
  return { accentColor }
}

// ── App icon ─────────────────────────────────────────────────────────────────

/** 只加载用户放在 resources/ 里的真实图标，找不到返回 null */
function loadFileIcon(): NativeImage | null {
  if (fileIcon !== undefined) return fileIcon

  const resourcesDir = join(app.getAppPath(), 'resources')
  for (const name of ['icon.ico', 'icon.png']) {
    const p = join(resourcesDir, name)
    if (existsSync(p)) {
      try {
        const img = nativeImage.createFromPath(p)
        if (!img.isEmpty()) {
          console.log('[Icon] Loaded from', p)
          fileIcon = img
          return fileIcon
        }
      } catch { /* continue */ }
    }
  }

  fileIcon = null
  return null
}

/** 托盘图标：有真实文件用真实的，否则用程序内生成的纯色 PNG 兜底 */
function createTrayIcon(): NativeImage {
  return loadFileIcon() ?? nativeImage.createFromBuffer(makeSolidPng(0x63, 0x66, 0xF1))
}

function recallDrawer(): void {
  if (!drawerWindow || drawerWindow.isDestroyed()) {
    createDrawerWindow()
    setSetting('drawerVisible', 'true')
    tray?.setContextMenu(buildTrayMenu())
    return
  }
  // Clear edge mode and move to center of primary display
  setSetting('drawerEdge', 'none')
  drawerWindow.webContents.send('drawer:setEdge', 'none')
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const [winW, winH] = drawerWindow.getSize()
  const cx = Math.round((width - winW) / 2)
  const cy = Math.round((height - winH) / 2)
  drawerWindow.setPosition(cx, cy)
  setSetting('drawerX', String(cx))
  setSetting('drawerY', String(cy))
  drawerWindow.show()
}

function toggleClipboardWindow(): void {
  incShortcutClip()
  if (!clipboardWindow || clipboardWindow.isDestroyed()) {
    createClipboardWindow()
    return
  }
  if (clipboardWindow.isVisible()) {
    clipboardWindow.hide()
  } else {
    showClipboardWindow()
  }
}

function showClipboardWindow(): void {
  if (!clipboardWindow || clipboardWindow.isDestroyed()) {
    createClipboardWindow()
    return
  }
  // 恢复上次位置，若无则居中底部
  const savedX = getSetting('clipboardWinX')
  const savedY = getSetting('clipboardWinY')
  if (savedX && savedY) {
    clipboardWindow.setPosition(parseInt(savedX), parseInt(savedY))
  } else {
    const { workArea } = screen.getPrimaryDisplay()
    const [w, h] = clipboardWindow.getSize()
    clipboardWindow.setPosition(
      Math.round(workArea.x + (workArea.width - w) / 2),
      Math.round(workArea.y + workArea.height - h - 12)
    )
  }
  clipboardWindow.show()
  clipboardWindow.focus()
  // Always refresh list when panel is shown (content may have changed while hidden)
  clipboardWindow.webContents.send('clipboard:updated')
}

function createClipboardWindow(): void {
  const savedX = getSetting('clipboardWinX')
  const savedY = getSetting('clipboardWinY')
  const w = parseInt(getSetting('clipboardWinW') || '480')
  const h = parseInt(getSetting('clipboardWinH') || '560')
  let x: number, y: number
  if (savedX && savedY) {
    x = parseInt(savedX); y = parseInt(savedY)
  } else {
    const { workArea } = screen.getPrimaryDisplay()
    x = Math.round(workArea.x + (workArea.width - w) / 2)
    y = Math.round(workArea.y + workArea.height - h - 12)
  }

  clipboardWindow = new BrowserWindow({
    x, y, width: w, height: h,
    minWidth: 320, minHeight: 400,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: false,
    webPreferences: {
      preload: join(__dirname, '../preload/clipboard.js'),
      contextIsolation: true,
      nodeIntegration: false,
    }
  })

  // Inject current theme vars via URL params (avoids async flicker on open)
  let accent = '#6366F1', accent2 = '#818CF8'
  let bg = '#0C0C18', surface = '#111122', surface2 = '#191930', border = '#28284A', text = '#E2E2F2', text2 = '#9090B8'
  try {
    const t = JSON.parse(getSetting('theme') ?? '{}')
    accent = t['accent'] ?? accent; accent2 = t['accent-2'] ?? accent2
    bg = t['bg'] ?? bg; surface = t['surface'] ?? surface; surface2 = t['surface-2'] ?? surface2
    border = t['border'] ?? border; text = t['text'] ?? text; text2 = t['text-2'] ?? text2
  } catch {}
  const lang = getSetting('language') ?? 'zh'
  const themeQuery = { accent, accent2, bg, surface, surface2, border, text, text2, lang }
  if (process.env['ELECTRON_RENDERER_URL']) {
    clipboardWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/clipboard.html?' + new URLSearchParams(themeQuery).toString())
  } else {
    clipboardWindow.loadFile(join(__dirname, '../renderer/clipboard.html'), { query: themeQuery })
  }

  // 防抖保存位置/大小
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const saveBounds = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (!clipboardWindow || clipboardWindow.isDestroyed()) return
      const [cx, cy] = clipboardWindow.getPosition()
      const [cw, ch] = clipboardWindow.getSize()
      setSetting('clipboardWinX', String(cx))
      setSetting('clipboardWinY', String(cy))
      setSetting('clipboardWinW', String(cw))
      setSetting('clipboardWinH', String(ch))
    }, 500)
  }
  clipboardWindow.on('move', saveBounds)
  clipboardWindow.on('resize', saveBounds)

  clipboardWindow.on('blur', () => {
    clipboardWindow?.hide()
  })

  clipboardWindow.once('ready-to-show', () => {
    clipboardWindow?.show()
    clipboardWindow?.focus()
  })
}

function notifyClipboardUpdated(): void {
  if (clipboardWindow && !clipboardWindow.isDestroyed() && clipboardWindow.isVisible()) {
    clipboardWindow.webContents.send('clipboard:updated')
  }
}

function startClipboardPolling(): void {
  if (_clipboardPollTimer) return
  let _clipProcessing = false
  _clipboardPollTimer = setInterval(() => {
    if (_clipProcessing) return  // 上一次还没处理完，跳过
    // 整个检测推到 setImmediate，不阻塞当前事件循环
    setImmediate(async () => {
      try {
        const formats = clipboard.availableFormats()
        const hasImage = formats.some(f => f.startsWith('image/') || f === 'image')

        // Text
        if (!hasImage) {
          const text = clipboard.readText()
          if (text && text !== _lastClipText) {
            _lastClipText = text
            clipboardAddItem('text', text, null, Buffer.byteLength(text, 'utf8'))
            notifyClipboardUpdated()
          }
        }

        // Image — 用 getSize() 快速判断是否变化，避免每次都读完整图片
        if (hasImage) {
          const img = clipboard.readImage()
          if (!img.isEmpty()) {
            const { width, height } = img.getSize()
            const quickKey = `${width}x${height}`
            if (quickKey === _lastClipImgHash) return  // 尺寸没变，大概率同一张图
            _clipProcessing = true
            try {
              const buf = img.toPNG()
              const hash = createHash('sha256').update(buf).digest('hex')
              if (hash !== _lastClipImgHash) {
                _lastClipImgHash = hash
                _lastClipText = ''
                mkdirSync(clipboardImgDir, { recursive: true })
                const imgPath = join(clipboardImgDir, `${Date.now()}.png`)
                await writeFile(imgPath, buf)
                clipboardAddItem('image', null, imgPath, buf.length, hash)
                notifyClipboardUpdated()
              }
            } finally { _clipProcessing = false }
          }
        } else {
          if (_lastClipImgHash) _lastClipImgHash = ''
        }
      } catch { _clipProcessing = false }
    })
  }, 2000)  // 2 秒轮询（从 1 秒降低）
}

function buildTrayMenu(): Electron.Menu {
  const drawerVisible = getSetting('drawerVisible') !== 'false'
  const isEn = (getSetting('language') ?? 'zh') === 'en'
  const L = isEn
    ? { show: 'Show Window', clipboard: 'Clipboard History', hideDrawer: 'Hide Floating Drawer', showDrawer: 'Show Floating Drawer', recall: 'Recall Drawer to Center', quit: 'Quit' }
    : { show: '显示窗口', clipboard: '剪贴板历史', hideDrawer: '隐藏悬浮窗', showDrawer: '显示悬浮窗', recall: '召回悬浮窗到屏幕中央', quit: '退出' }
  return Menu.buildFromTemplate([
    { label: L.show, click: () => showMainWindow('tray-menu') },
    { label: L.clipboard, click: () => showClipboardWindow() },
    {
      label: drawerVisible ? L.hideDrawer : L.showDrawer,
      click: () => {
        if (drawerVisible) {
          drawerWindow?.hide()
          setSetting('drawerVisible', 'false')
        } else {
          if (!drawerWindow || drawerWindow.isDestroyed()) {
            createDrawerWindow()
          } else {
            drawerWindow.show()
          }
          setSetting('drawerVisible', 'true')
        }
        tray?.setContextMenu(buildTrayMenu())
      }
    },
    { label: L.recall, click: () => recallDrawer() },
    { type: 'separator' },
    { label: L.quit, click: () => app.quit() }
  ])
}

function createTray(): void {
  try {
    const customIconPath = getSetting('appCustomIcon') ?? ''
    const trayIcon = (() => {
      if (customIconPath && existsSync(customIconPath)) {
        try { const img = nativeImage.createFromPath(customIconPath); if (!img.isEmpty()) return img } catch {}
      }
      return createTrayIcon()
    })()
    tray = new Tray(trayIcon)
    tray.setToolTip(getSetting('appTitle') || 'AI小抽屉')
    tray.setContextMenu(buildTrayMenu())
    tray.on('click', () => {
      if (!mainWindow) return
      incWakeCount()
      showMainWindow('tray')
      mainWindow.webContents.send('window:trayWake')
    })
  } catch (e) {
    console.error('[Tray] Failed to create tray icon:', e)
    // Retry with fallback solid color icon
    try {
      tray = new Tray(nativeImage.createFromBuffer(makeSolidPng(0x63, 0x66, 0xF1)))
      tray.setToolTip('AI Cubby')
      tray.on('click', () => showMainWindow('tray-fallback'))
    } catch (e2) {
      console.error('[Tray] Fallback also failed:', e2)
    }
  }
}

// Legacy named-preset → numeric (0-100) migration map
const DRAWER_SIZE_LEGACY: Record<string, number> = { xs: 5, small: 20, medium: 40, large: 60, xl: 85 }
function drawerSizeFromValue(v: number): { w: number; h: number } {
  // Exponential scale: 0→32px wide … 100→256px wide, aspect ratio ~1.2
  const minW = 32, maxW = 256
  const w = Math.round(minW * Math.pow(maxW / minW, v / 100))
  return { w, h: Math.round(w * 1.2) }
}
function getDrawerSizeValue(): number {
  const raw = getSetting('drawerSize') ?? '40'
  const n = parseFloat(raw)
  if (!isNaN(n)) return Math.max(0, Math.min(100, n))
  return DRAWER_SIZE_LEGACY[raw] ?? 40
}

function createDrawerWindow(): void {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const { w: winW, h: winH } = drawerSizeFromValue(getDrawerSizeValue())
  const opacityVal = parseFloat(getSetting('drawerOpacity') ?? '1')
  const savedX = getSetting('drawerX')
  const savedY = getSetting('drawerY')
  const rawX = savedX !== null ? parseInt(savedX) : width - winW
  const rawY = savedY !== null ? parseInt(savedY) : Math.round((height - winH) / 2)
  // Clamp to keep at least 20px of the window visible on screen
  const startX = Math.max(-winW + 20, Math.min(rawX, width - 20))
  const startY = Math.max(0, Math.min(rawY, height - 20))
  drawerWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: startX,
    y: startY,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: true,
    webPreferences: {
      preload: join(__dirname, '../preload/drawer.js'),
      contextIsolation: true,
      nodeIntegration: false,
    }
  })
  drawerWindow.on('closed', () => { drawerWindow = null })
  drawerWindow.setOpacity(isNaN(opacityVal) ? 1 : opacityVal)
  // Ensure drawer stays above all other windows in the TOPMOST z-order
  drawerWindow.setAlwaysOnTop(true, 'screen-saver')
  drawerWindow.webContents.on('did-finish-load', () => {
    drawerWindow?.moveTop()
    const dataUrl = iconToDataUrl(getSetting('drawerCustomIcon') ?? '')
    if (dataUrl) drawerWindow?.webContents.send('drawer:setCustomIcon', dataUrl)
  })
  drawerWindow.on('show', () => drawerWindow?.moveTop())

  // Inject current accent colors + edge setting via URL (avoids async flicker on first paint)
  let dAccent = '#6366F1', dAccent2 = '#818CF8'
  try {
    const t = JSON.parse(getSetting('theme') ?? '{}')
    dAccent = t['accent'] ?? dAccent; dAccent2 = t['accent-2'] ?? dAccent2
  } catch {}
  const dEdge = getSetting('drawerEdge') ?? 'none'
  const dStripLen = getSetting('drawerStripLen') ?? '50'
  const dStripWid = getSetting('drawerStripWid') ?? '14'
  const dLang = getSetting('language') ?? 'zh'
  const drawerQuery = '?' + new URLSearchParams({ accent: dAccent, accent2: dAccent2, edge: dEdge, stripLen: dStripLen, stripWid: dStripWid, lang: dLang }).toString()
  if (process.env['ELECTRON_RENDERER_URL']) {
    drawerWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/drawer.html' + drawerQuery)
  } else {
    drawerWindow.loadFile(join(__dirname, '../renderer/drawer.html'), { query: { accent: dAccent, accent2: dAccent2, edge: dEdge, stripLen: dStripLen, stripWid: dStripWid, lang: dLang } })
  }
}

const ICON_MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
function iconToDataUrl(filePath: string): string | null {
  if (!filePath || !existsSync(filePath)) return null
  try {
    const mime = ICON_MIME[extname(filePath).toLowerCase()] ?? 'image/png'
    const data = readFileSync(filePath).toString('base64')
    return `data:${mime};base64,${data}`
  } catch { return null }
}

function openDrawerSettings(): void {
  if (drawerSettingsWindow && !drawerSettingsWindow.isDestroyed()) {
    drawerSettingsWindow.focus()
    return
  }
  const db = drawerWindow?.getBounds()
  if (!db) return
  const sw = 248, sh = 350
  const disp = screen.getDisplayNearestPoint({ x: db.x, y: db.y })
  const wa = disp.workArea
  const sx = Math.max(wa.x, Math.min(db.x - sw - 8, wa.x + wa.width - sw))
  const sy = Math.max(wa.y, Math.min(db.y + Math.round((db.height - sh) / 2), wa.y + wa.height - sh))
  // Inject all theme vars into URL for synchronous application (avoids async flicker)
  let accent = '#6366F1', accent2 = '#818CF8'
  let bg = '#0C0C18', surface = '#111122', border = '#28284A', text = '#E2E2F2', text2 = '#9090B8'
  try {
    const t = JSON.parse(getSetting('theme') ?? '{}')
    accent = t['accent'] ?? accent; accent2 = t['accent-2'] ?? accent2
    bg = t['bg'] ?? bg; surface = t['surface'] ?? surface; border = t['border'] ?? border
    text = t['text'] ?? text; text2 = t['text-2'] ?? text2
  } catch {}
  const dsLang = getSetting('language') ?? 'zh'
  const _q = new URLSearchParams({ accent, accent2, bg, surface, border, text, text2, lang: dsLang }).toString()
  const query = '?' + _q
  drawerSettingsWindow = new BrowserWindow({
    width: sw, height: sh, x: sx, y: sy,
    transparent: true, frame: false, alwaysOnTop: true,
    skipTaskbar: true, resizable: false, movable: false, focusable: true,
    webPreferences: {
      preload: join(__dirname, '../preload/drawerSettings.js'),
      contextIsolation: true, nodeIntegration: false,
    }
  })
  drawerSettingsWindow.on('closed', () => { drawerSettingsWindow = null })
  drawerSettingsWindow.setAlwaysOnTop(true, 'screen-saver')
  if (process.env['ELECTRON_RENDERER_URL']) {
    drawerSettingsWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/drawer-settings.html' + query)
  } else {
    drawerSettingsWindow.loadFile(join(__dirname, '../renderer/drawer-settings.html'), { query: { accent, accent2, bg, surface, border, text, text2, lang: dsLang } })
  }
}

function createMasonryWindow(items: Array<{ path: string; title: string }>): void {
  masonryPaths = items
  if (masonryWindow && !masonryWindow.isDestroyed()) {
    masonryWindow.webContents.send('masonry:update', items)
    masonryWindow.focus()
    return
  }

  // 恢复上次窗口大小和位置
  let savedBounds: { x?: number; y?: number; width: number; height: number } = { width: 1100, height: 750 }
  try {
    const raw = getSetting('masonryWindowBounds')
    if (raw) savedBounds = { ...savedBounds, ...JSON.parse(raw) }
  } catch { /* use defaults */ }

  masonryWindow = new BrowserWindow({
    ...savedBounds,
    minWidth: 400, minHeight: 300,
    show: false, frame: false,
    title: '瀑布流预览',
    backgroundColor: '#0C0C18',
    ...(loadFileIcon() ? { icon: loadFileIcon()! } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  masonryWindow.on('ready-to-show', () => masonryWindow?.show())
  masonryWindow.on('closed', () => { masonryWindow = null })

  // 拖拽/缩放后保存窗口边界（防抖 500ms）
  let saveMasonryBoundsTimer: ReturnType<typeof setTimeout>
  function saveMasonryBounds() {
    clearTimeout(saveMasonryBoundsTimer)
    saveMasonryBoundsTimer = setTimeout(() => {
      if (masonryWindow && !masonryWindow.isMinimized()) {
        setSetting('masonryWindowBounds', JSON.stringify(masonryWindow.getBounds()))
      }
    }, 500)
  }
  masonryWindow.on('resize', saveMasonryBounds)
  masonryWindow.on('move', saveMasonryBounds)

  if (process.env['ELECTRON_RENDERER_URL']) {
    masonryWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '?window=masonry')
  } else {
    masonryWindow.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: 'masonry' } })
  }
}

function openDropImportWindow(items: Array<{ type: string; title: string; file_path: string; meta?: string }>): void {
  dropImportItems = items
  if (dropImportWindow && !dropImportWindow.isDestroyed()) {
    dropImportWindow.webContents.send('dropWindow:items', items)
    dropImportWindow.show()
    dropImportWindow.focus()
    return
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  dropImportWindow = new BrowserWindow({
    width: 560, height: 460,
    x: Math.round((sw - 560) / 2), y: Math.round((sh - 460) / 2),
    show: false, frame: false,
    title: '导入文件',
    backgroundColor: '#0C0C18',
    ...(loadFileIcon() ? { icon: loadFileIcon()! } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  dropImportWindow.on('ready-to-show', () => {
    dropImportWindow?.show()
    dropImportWindow?.focus()
  })
  dropImportWindow.on('closed', () => { dropImportWindow = null })

  if (process.env['ELECTRON_RENDERER_URL']) {
    dropImportWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '?window=drop-import')
  } else {
    dropImportWindow.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: 'drop-import' } })
  }
}

/** 保存图标文件 + 更新窗口/托盘图标 + 通知主窗口 */
function applyCustomIcon(dest: string): string | null {
  setSetting('appCustomIcon', dest)
  try {
    const img = nativeImage.createFromPath(dest)
    if (!img.isEmpty()) {
      mainWindow?.setIcon(img)
      tray?.setImage(img)
    }
  } catch { /* unsupported format */ }
  const dataUrl = iconToDataUrl(dest)
  mainWindow?.webContents.send('app:iconChanged', dataUrl)
  return dataUrl
}

function openIconPickerWindow(): void {
  if (iconPickerWindow && !iconPickerWindow.isDestroyed()) {
    iconPickerWindow.focus()
    return
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const W = 340, H = 280
  const theme = (() => { try { return JSON.parse(getSetting('theme') ?? '{}') } catch { return {} } })()
  const accent   = theme['accent']    ?? '#6366F1'
  const accent2  = theme['accent-2']  ?? '#818CF8'
  const bg       = theme['bg']        ?? '#0C0C18'
  const surface  = theme['surface']   ?? '#111122'
  const surface2 = theme['surface-2'] ?? '#191930'
  const border   = theme['border']    ?? '#28284A'
  const text     = theme['text']      ?? '#E2E2F2'
  const text2    = theme['text-2']    ?? '#9090B8'
  const lang     = getSetting('language') ?? 'zh'
  const query = new URLSearchParams({ accent, accent2, bg, surface, surface2, border, text, text2, lang }).toString()

  iconPickerWindow = new BrowserWindow({
    width: W, height: H,
    x: Math.round((sw - W) / 2), y: Math.round((sh - H) / 2),
    show: false, frame: false,
    title: '更换应用图标',
    backgroundColor: bg,
    resizable: false,
    ...(loadFileIcon() ? { icon: loadFileIcon()! } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/iconPicker.js'),
      contextIsolation: true, nodeIntegration: false,
    }
  })
  iconPickerWindow.on('ready-to-show', () => { iconPickerWindow?.show(); iconPickerWindow?.focus() })
  iconPickerWindow.on('closed', () => { iconPickerWindow = null })
  if (process.env['ELECTRON_RENDERER_URL']) {
    iconPickerWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/icon-picker.html?' + query)
  } else {
    iconPickerWindow.loadFile(join(__dirname, '../renderer/icon-picker.html'), { query: { accent, accent2, bg, surface, surface2, border, text, text2, lang } })
  }
}

function createWindow(): void {
  // 恢复上次窗口位置和大小
  let savedBoundsValue: unknown
  try {
    const raw = getSetting('windowBounds')
    if (raw) savedBoundsValue = JSON.parse(raw)
  } catch { /* use defaults */ }
  const savedBounds = initialWindowBounds(savedBoundsValue, screen)

  const wasMaximized  = getSetting('windowMaximized') === 'true'
  const savedAppTitle = getSetting('appTitle') || 'AI小抽屉'
  app.setName(savedAppTitle)
  const savedAppIconPath = getSetting('appCustomIcon') ?? ''
  const savedAppIcon = savedAppIconPath && existsSync(savedAppIconPath)
    ? (() => { try { const img = nativeImage.createFromPath(savedAppIconPath); return img.isEmpty() ? null : img } catch { return null } })()
    : null

  mainWindow = new BrowserWindow({
    ...savedBounds,
    minWidth: Math.min(900, savedBounds.width),
    minHeight: Math.min(600, savedBounds.height),
    show: false,
    frame: false,
    transparent: true,       // Allows smart theme to show WE wallpaper through
    backgroundColor: '#00000000',
    skipTaskbar: false,
    title: savedAppTitle,
    ...(savedAppIcon ? { icon: savedAppIcon } : loadFileIcon() ? { icon: loadFileIcon()! } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const window = mainWindow
  mainWindowState = new MainWindowState(window, screen, ({ maximized, normalBounds }) => {
    setSetting('windowMaximized', String(maximized))
    setSetting('windowBounds', JSON.stringify(normalBounds))
    if (!window.webContents.isDestroyed()) window.webContents.send('window:maximizeChange', maximized)
  })

  // Ctrl+Shift+I 打开 DevTools（仅开发模式）
  if (!app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (_e, input) => {
      if (input.control && input.shift && input.key.toLowerCase() === 'i') {
        mainWindow?.webContents.toggleDevTools()
      }
    })
  }

  // 阻止网页 <title> 标签覆盖用户保存的应用名称
  mainWindow.on('page-title-updated', (e) => e.preventDefault())

  mainWindow.on('ready-to-show', () => {
    // 页面加载完成后重新应用保存的标题（防止 HTML <title> 覆盖）
    mainWindow?.setTitle(savedAppTitle)
    if (wasMaximized) mainWindowState?.maximize()
    if (process.env['AI_CUBBY_VISUAL_NON_INTRUSIVE'] === '1') {
      mainWindow?.setSkipTaskbar(true)
      mainWindow?.showInactive()
      mainWindow?.blur()
      drawerWindow?.hide()
      return
    }
    const showOnAutoStart = getSetting('showOnAutoStart') === 'true'
    if (!launchedHidden || showOnAutoStart) {
      console.log('[Boot] SHOWING window')
      showMainWindow('boot')
    } else {
      console.log('[Boot] HIDING window (autostart silent mode)')
      // 自动启动隐藏模式：任务栏不显示，tray + 悬浮窗为入口
      mainWindow?.setSkipTaskbar(true)
      if (getSetting('drawerVisible') !== 'false') drawerWindow?.show()
    }
  })

  // 最小化 → 保留任务栏图标，不隐藏窗口
  mainWindow.on('minimize', () => {
    if (getSetting('drawerVisible') !== 'false') drawerWindow?.show()
  })

  // 从最小化还原 → 隐藏抽屉
  mainWindow.on('restore', () => {
    mainWindow?.setSkipTaskbar(false)
    drawerWindow?.hide()
  })
  mainWindow.on('show', () => {
    drawerWindow?.hide()
  })
  mainWindow.on('focus', () => {
    drawerWindow?.hide()
  })

  // 关闭按钮 → 隐藏到托盘，而非退出
  mainWindow.on('close', (event) => {
    if (!willQuit) {
      event.preventDefault()
      hideMainToDrawer()
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// Smoke runs use an isolated profile and must coexist with the installed app.
const gotLock = isSmokeTest || app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
  // app.quit() 是异步的，不会阻止后续同步代码执行
  // 必须用 process.exit() 立即退出，否则 app.whenReady() 会继续执行
  // 导致 globalShortcut 在 app ready 之前被调用而崩溃
  process.exit(0)
} else {
  app.on('second-instance', (_e, commandLine) => {
    // If the second instance was also launched hidden (e.g., duplicate autostart entries
    // firing at boot), do NOT show the window — just let the first instance stay hidden.
    if (commandLine?.includes('--hidden')) return
    if (mainWindow) {
      incWakeCount()
      showMainWindow('second-instance')
    }
  })
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)

  // local://local-file/D:/path/to/file → 本地文件流式响应
  // 注意：Chromium 对 standard scheme 解析 local:///C:/path 时会把 C: 当成 hostname，
  // 解决方法：前端统一用 local://local-file/C:/path 格式，这里从 pathname 提取路径。
  //
  // 大文件（视频等）使用 createReadStream 流式读取 + Range 支持，避免一次性加载到内存导致 OOM。
  const MIME_MAP: Record<string, string> = {
    '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
    '.mov': 'video/quicktime', '.wmv': 'video/x-ms-wmv', '.webm': 'video/webm',
    '.flv': 'video/x-flv', '.m4v': 'video/mp4',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
    '.ico': 'image/x-icon', '.avif': 'image/avif', '.tiff': 'image/tiff',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac',
    '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wma': 'audio/x-ms-wma',
  }

  function streamToWeb(nodeStream: ReturnType<typeof createReadStream>): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        nodeStream.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
        nodeStream.on('end', () => controller.close())
        nodeStream.on('error', (err) => controller.error(err))
      },
      cancel() { nodeStream.destroy() }
    })
  }

  protocol.handle('local', async (request) => {
    const url = new URL(request.url)
    const filePath = decodeURIComponent(url.pathname.slice(1))

    try {
      const fileStat = statSync(filePath)
      const fileSize = fileStat.size
      const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
      const mime = MIME_MAP[ext] ?? 'application/octet-stream'
      const range = request.headers.get('range')

      // Range 请求：只读取请求的字节范围（视频 seek 必须）
      if (range) {
        const m = range.match(/bytes=(\d+)-(\d*)/)
        if (m) {
          const start = parseInt(m[1], 10)
          const end = m[2] ? parseInt(m[2], 10) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1)
          return new Response(streamToWeb(createReadStream(filePath, { start, end })), {
            status: 206,
            headers: {
              'Content-Range': `bytes ${start}-${end}/${fileSize}`,
              'Content-Length': String(end - start + 1),
              'Accept-Ranges': 'bytes',
              'Content-Type': mime,
            }
          })
        }
      }


      // 各种大小的文件统统采用直连文件流响应（避开 net.fetch 的潜在 Bug）
      return new Response(streamToWeb(createReadStream(filePath)), {
        status: 200,
        headers: {
          'Content-Length': String(fileSize),
          'Accept-Ranges': 'bytes',
          'Content-Type': mime,
        }
      })
    } catch (e: any) {
      console.error('[Protocol] failed:', filePath, e?.message)
      return new Response('Not found', { status: 404 })
    }
  })

  ensureProfiles()
  initDatabase()
  // Dir-tag feature: apply setting and run one-time retroactive migration
  setShowDirTags(getSetting('autoDirTag') !== 'false')
  cleanupDirTagsForManagedNotes()
  runDirTagMigration()
  // 自动清理剪贴板历史（根据设置，启动时执行一次）
  const autoCleanDays = parseInt(getSetting('clipboardAutoCleanDays') || '0')
  if (autoCleanDays > 0) {
    clipboardCleanup(autoCleanDays * 24 * 60 * 60 * 1000)
  }
  // 剪贴板图片目录（与 profile DB 同级，dataDir 在 initDatabase() 后已赋值）
  clipboardImgDir = join(dataDir, 'clipboard')
  mkdirSync(clipboardImgDir, { recursive: true })
  registerIpcHandlers(win => win === mainWindow ? mainWindowState : null)
  const libraryPath = getProfileDataLocation().dbPath
  const agentSettings = createAgentSettings(agentHome(), libraryPath, desktopVersion)
  const editing = new Set<string>()
  ipcMain.on('agent:editing', (event, ids) => {
    if (event.sender !== mainWindow?.webContents || !Array.isArray(ids)) return
    editing.clear()
    for (const id of ids) if (typeof id === 'string') editing.add(id)
  })
  const writer = createWriter(agentSettings.channel, async (action, args) => {
    const { write } = await import('./agent/writes')
    const access = agentSettings.status()
    if (willQuit || !access.writeLibrary || getSetting('consent_given') !== '1' ||
        getProfileDataLocation().dbPath !== libraryPath) return { error: 'WRITE_DISABLED' }
    const result = write(action, args, editing, access.deleteLibrary)
    if (mainWindow && !mainWindow.isDestroyed()) {
      if ('deleted' in result || 'restored' in result) {
        if ('deleted' in result && result.deleted) mainWindow.webContents.send('agent:removed', result.deleted.map(item => item.id))
        else mainWindow.webContents.send('resources:reload')
        mainWindow.webContents.send('agent:trash-changed')
      } else if ('results' in result) {
        const ids = [...new Set(result.results.map(item => item.id))]
        mainWindow.webContents.send('resource:batch', ids.map(getResourceById).filter(Boolean))
      } else if ('id' in result) {
        const resource = getResourceById(result.id)
        if (resource) mainWindow.webContents.send('resource:new', resource)
      }
    }
    return result
  })
  app.on('before-quit', writer.stop)
  if ((app.isPackaged || isSmokeTest) && getSetting('consent_given') === '1') {
    writer.sync(agentSettings.apply('startup').writeLibrary)
  }
  function requireLibraryWindow(event: Electron.IpcMainInvokeEvent) {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Main window required')
    }
  }
  // The owner can undo an assistant cleanup even after disconnecting all agents.
  ipcMain.handle('agent:trash', async (event, offset: number) => {
    requireLibraryWindow(event)
    const { listTrash, prepareVisibility, schemas } = await import('./agent/library')
    const db = getDb()
    prepareVisibility(db)
    return listTrash(db, schemas['list-trash'].parse({ offset, limit: 20 }))
  })
  ipcMain.handle('agent:restore', async (event, trashIds: string[]) => {
    requireLibraryWindow(event)
    const { write } = await import('./agent/writes')
    if (willQuit || getProfileDataLocation().dbPath !== libraryPath) return false
    const result = write('restore', { trashIds }, editing, false)
    if (!('restored' in result)) return false
    event.sender.send('resources:reload')
    return true
  })
  ipcMain.handle('agent:settings', async (event, action?: AgentAction) => {
    requireLibraryWindow(event)
    if (action === undefined) return agentSettings.status()
    if (!['enable', 'disable', 'allow', 'allow-write', 'allow-delete', 'restrict', 'repair'].includes(action) || getSetting('consent_given') !== '1') {
      throw new Error('Invalid action')
    }
    const status = agentSettings.apply(action)
    writer.sync(status.writeLibrary)
    if (!status.deleteLibrary) (await import('./agent/trash')).clearPreviews()
    return status
  })
  void refreshAccountStatus(true).then(status => {
    if (status.betaAccess) void processPendingSearchJudgments()
  }).catch(error => console.warn('[account] startup refresh failed:', error instanceof Error ? error.message : error))
  setOnLanguageChange(() => tray?.setContextMenu(buildTrayMenu()))

  // ── AI Manager ────────────────────────────────────────────
  {
    const workerDir = join(__dirname)  // workers built alongside main.js
    initAiManager(getDb(), workerDir, dataDir)
    onStatusChange((s) => {
      for (const wc of webContents.getAllWebContents()) {
        wc.send('ai:statusChange', s)
      }
    })
    onProgress((p) => {
      for (const wc of webContents.getAllWebContents()) {
        wc.send('ai:progress', p)
      }
    })
    ipcMain.handle('ai:getStatus', () => getAiStatus())
    ipcMain.handle('ai:enable', () => enableAi(workerDir))
    ipcMain.handle('ai:disable', () => disableAi())
    ipcMain.handle('ai:search', (_e, query: string, topK?: number) => semanticSearch(query, topK))
    ipcMain.handle('ai:getContentStatus', (_e, resourceId: string) => {
      const row = getDb().prepare(
        'SELECT fetch_status, is_truncated FROM resource_content WHERE resource_id = ?'
      ).get(resourceId) as { fetch_status: string; is_truncated: number } | undefined
      return row ? { status: row.fetch_status, isTruncated: !!row.is_truncated } : null
    })
    ipcMain.handle('ai:getIndexInfo', (_e, resourceId: string) => {
      const db = getDb()
      // Metadata embedding
      const meta = db.prepare(
        'SELECT chunk_text FROM resource_embeddings WHERE resource_id = ? AND chunk_index = -1'
      ).get(resourceId) as { chunk_text: string } | undefined
      // Content
      const content = db.prepare(
        'SELECT text, fetch_status, is_truncated, word_count FROM resource_content WHERE resource_id = ?'
      ).get(resourceId) as { text: string | null; fetch_status: string; is_truncated: number; word_count: number } | undefined
      // Chunk count
      const chunks = db.prepare(
        'SELECT COUNT(*) as cnt FROM resource_embeddings WHERE resource_id = ? AND chunk_index >= 0'
      ).get(resourceId) as { cnt: number }
      return {
        metadataText: meta?.chunk_text ?? null,
        hasMetadataEmbedding: !!meta,
        contentStatus: content?.fetch_status ?? 'pending',
        contentPreview: content?.text?.substring(0, 300) ?? null,
        contentTruncated: !!(content?.is_truncated),
        wordCount: content?.word_count ?? 0,
        contentChunks: chunks.cnt,
      }
    })
    ipcMain.handle('ai:reindex', () => forceReindex())
    ipcMain.handle('ai:pauseIndex', () => pauseIndex())
    ipcMain.handle('ai:resumeIndex', () => resumeIndex())
    ipcMain.handle('ai:isIndexPaused', () => isIndexPaused())
    ipcMain.handle('ai:isModelInstalled', () => isModelInstalled())
  }
  // ── Smart theme ───────────────────────────────────────
  ipcMain.handle('theme:smart:getData', () => getSmartThemeData())
  // Push accent color change immediately when Windows/WE updates it
  systemPreferences.on('accent-color-changed' as any, () => {
    const data = getSmartThemeData()
    for (const wc of webContents.getAllWebContents()) {
      if (!wc.isDestroyed()) wc.send('theme:accent-changed', data)
    }
  })
  ipcMain.handle('masonry:open', (_e, items: Array<{ path: string; title: string }>) => { createMasonryWindow(items) })
  ipcMain.handle('masonry:getPaths', () => masonryPaths)
  ipcMain.handle('masonry:minimize', () => { masonryWindow?.minimize() })
  ipcMain.handle('masonry:close', () => { masonryWindow?.close() })

  // ── 开机自启动（便携版适配） ──────────────────────────
  // 首次运行默认开启；每次启动验证注册表路径与当前 exe 一致（便携版移动文件夹后自动修正）
  // 仅在用户没有显式关闭时执行生效
  if (!app.isPackaged && !isSmokeTest) {
    // 开发环境下强行清理 electron.exe 的启动项，避免开机白板窗口
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath })
  } else if (!isSmokeTest) {
    const userDisabled = getSetting('autoStartDisabled') === 'true'
    // Prefer the launcher exe (root AI-Cubby.exe) over the Electron exe in core/.
    // Self-heal scenarios:
    //   1. LAUNCHER_EXE missing (updater restart) → infer from core/ parent
    //   2. LAUNCHER_EXE set but file doesn't exist (folder renamed) → infer from core/ parent
    let exePath = process.env.LAUNCHER_EXE ?? process.execPath
    const inCore = basename(dirname(process.execPath)).toLowerCase() === 'core'
    if (inCore && (!process.env.LAUNCHER_EXE || !existsSync(exePath))) {
      const inferred = join(dirname(dirname(process.execPath)), basename(process.execPath))
      if (existsSync(inferred)) {
        exePath = inferred
        process.env.LAUNCHER_EXE = inferred
        console.log('[AutoStart] Self-healed LAUNCHER_EXE:', inferred)
      }
    }
    // 清理所有旧的 electron.app.* / com.squirrel.*AI-Cubby* / AI-Cubby 启动项
    // 必须用 PowerShell .NET Registry API，reg.exe 输出为系统 code page（中文 Windows = GBK），
    // 含中文的 key 名读取后乱码，reg delete 找不到条目。
    const REG_NAME = 'AI-Cubby'
    const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    try {
      const { execFileSync } = require('child_process')
      const ps = [
        `$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run',$true)`,
        `if($k){$k.GetValueNames()|Where-Object{$_ -like 'electron.app.*' -or $_ -like 'com.squirrel.*AI-Cubby*' -or $_ -eq 'AI-Cubby'}|ForEach-Object{try{$k.DeleteValue($_);Write-Host "Removed: $_"}catch{}};$k.Close()}`,
      ].join(';')
      const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps],
        { encoding: 'utf8', timeout: 8000 })
      if (out.trim()) console.log('[AutoStart] Cleanup:', out.trim())
    } catch (e: any) {
      console.error('[AutoStart] Registry cleanup failed:', e?.message)
    }

    if (!userDisabled) {
      // Write directly via reg.exe to guarantee --hidden arg is preserved.
      // setLoginItemSettings with custom path silently drops args on some Windows configurations.
      // Use execFileSync (not execSync) to avoid shell quoting issues with paths containing spaces.
      try {
        const { execFileSync } = require('child_process')
        // Registry value stored as: "C:\...\AI-Cubby.exe" --hidden
        const regValue = `"${exePath}" --hidden`
        execFileSync('reg', ['add', REG_KEY, '/v', REG_NAME, '/t', 'REG_SZ', '/d', regValue, '/f'], { timeout: 5000 })
        setSetting('autoStartInitialized', 'true')
        console.log('[AutoStart] Registered via reg.exe, exe:', exePath)
      } catch (e: any) {
        console.error('[AutoStart] reg add failed:', e?.message)
        // Fallback to setLoginItemSettings
        app.setLoginItemSettings({ openAtLogin: true, path: exePath, args: ['--hidden'] })
      }
    } else {
      console.log('[AutoStart] Skipped (User disabled)')
    }
  }

  // ── 开始菜单快捷方式（仅打包版，失败静默）──────────────────
  if (app.isPackaged && !isSmokeTest) {
    try {
      const lang = getSetting('language') ?? 'zh'
      const appTitle = getSetting('appTitle') || (lang === 'en' ? 'AI Cubby' : 'AI小抽屉')
      const startMenuDir = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
      const lnkPath = join(startMenuDir, `${appTitle}.lnk`)
      const exePath = process.env.LAUNCHER_EXE ?? process.execPath
      const exeName = basename(exePath).toLowerCase()
      // 清理旧的 AI-Cubby 快捷方式（匹配 exe 名或指向不存在的目标）
      try {
        for (const f of readdirSync(startMenuDir)) {
          if (!f.endsWith('.lnk')) continue
          const fullPath = join(startMenuDir, f)
          if (f === `${appTitle}.lnk`) continue
          try {
            const detail = shell.readShortcutLink(fullPath)
            const targetName = basename(detail.target || '').toLowerCase()
            // 删除条件：指向同名 exe（任何路径），或目标文件已不存在
            if (targetName === exeName || (targetName && !existsSync(detail.target))) {
              unlinkSync(fullPath)
              console.log('[StartMenu] Removed stale shortcut:', f)
            }
          } catch {}
        }
      } catch {}
      shell.writeShortcutLink(lnkPath, 'create', {
        target: exePath,
        description: lang === 'en' ? 'AI Cubby — Desktop Organizer & File Search' : 'AI小抽屉 — 桌面整理与文件搜索',
      })
      console.log('[StartMenu] Shortcut:', lnkPath)
    } catch {}
  }

  createTray()
  createWindow()
  mainWindow?.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) editing.clear()
  })

  // ── 首次安装次日提示（仅出现一次）────────────────────────
  // 安装当天记录日期；次日（D1）首次启动时弹一次 Toast，此后永不再弹。
  // 所有操作静默失败，不影响主流程。
  if (app.isPackaged) {
    try {
      const today = new Date().toISOString().slice(0, 10)  // YYYY-MM-DD
      if (!getSetting('installDate')) setSetting('installDate', today)
      if (!getSetting('firstRunNotified')) {
        const installDate = getSetting('installDate')
        if (installDate && today > installDate) {
          setSetting('firstRunNotified', 'true')
          const lang = getSetting('language') ?? 'zh'
          const hotkeyWake = getSetting('hotkeyWake') ?? 'Alt+Space'
          const isZh = lang !== 'en'
          setTimeout(() => {
            try {
              new Notification({
                title: isZh ? 'AI小抽屉 已在后台静默运行' : 'AI Cubby is running in background',
                body: isZh
                  ? `随时按下 ${hotkeyWake} 即可秒开工作台。此提示仅出现一次，以后不再弹出。`
                  : `Press ${hotkeyWake} anytime to open your workspace. This is a one-time notice — it will never appear again.`,
                silent: true,
              }).show()
            } catch { /* non-critical */ }
          }, 3000)
        }
      }
    } catch { /* non-critical */ }
  }

  // ── Debug console ──────────────────────────────────────
  let debugWindow: BrowserWindow | null = null
  const debugLogBuffer: string[] = []
  const origLog = console.log
  const origErr = console.error
  function pushDebugLog(level: string, args: any[]) {
    const text = args.map(a => typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a)).join(' ')
    const line = `[${new Date().toLocaleTimeString('en-US', { hour12: false })}] [${level}] ${text}`
    debugLogBuffer.push(line)
    if (debugLogBuffer.length > 2000) debugLogBuffer.splice(0, 500)
    if (debugWindow && !debugWindow.isDestroyed()) debugWindow.webContents.send('debug:log', line)
  }
  console.log = (...args: any[]) => { origLog.apply(console, args); pushDebugLog('LOG', args) }
  console.error = (...args: any[]) => { origErr.apply(console, args); pushDebugLog('ERR', args) }

  ipcMain.handle('app:openDebugConsole', () => {
    if (debugWindow && !debugWindow.isDestroyed()) { debugWindow.focus(); return }
    debugWindow = new BrowserWindow({
      width: 800, height: 500, title: 'Debug Console', autoHideMenuBar: true,
      webPreferences: { contextIsolation: false, nodeIntegration: true }
    })
    debugWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!DOCTYPE html><html><head><style>
body{margin:0;background:#0a0a14;color:#ccc;font:12px/1.6 Consolas,Monaco,monospace}
#log{padding:8px 12px;white-space:pre-wrap;word-break:break-all}
.line-ERR{color:#f87171}.line-LOG{color:#d1d5db}
</style></head><body><div id="log"></div><script>
const{ipcRenderer}=require('electron');const el=document.getElementById('log');
function addLine(t){const d=document.createElement('div');d.className=t.includes('[ERR]')?'line-ERR':'line-LOG';d.textContent=t;el.appendChild(d);window.scrollTo(0,document.body.scrollHeight)}
ipcRenderer.invoke('debug:getBuffer').then(l=>l.forEach(addLine));
ipcRenderer.on('debug:log',(_,l)=>addLine(l));
</script></body></html>`)}`)
    debugWindow.on('closed', () => { debugWindow = null })
  })
  ipcMain.handle('debug:getBuffer', () => debugLogBuffer.slice(-500))

  // ── 应用标题 / 图标 IPC ───────────────────────────────
  ipcMain.handle('app:setTitle', (_e, title: string) => {
    const t = title || 'AI小抽屉'
    mainWindow?.setTitle(t)
    tray?.setToolTip(t)
  })

  ipcMain.handle('app:getCustomIcon', () => {
    return iconToDataUrl(getSetting('appCustomIcon') ?? '')
  })

  ipcMain.handle('app:pickIcon', () => {
    openIconPickerWindow()
  })

  ipcMain.handle('app:clearIcon', () => {
    const p = getSetting('appCustomIcon') ?? ''
    if (p) { try { unlinkSync(p) } catch {} }
    setSetting('appCustomIcon', '')
    const defaultIcon = loadFileIcon() ?? nativeImage.createFromBuffer(makeSolidPng(0x63, 0x66, 0xF1))
    mainWindow?.setIcon(defaultIcon)
    tray?.setImage(defaultIcon)
    mainWindow?.webContents.send('app:iconChanged', null)
  })

  // ── 图标选择弹窗 IPC ─────────────────────────────────
  ipcMain.handle('iconPicker:getCurrentIcon', () => {
    return iconToDataUrl(getSetting('appCustomIcon') ?? '')
  })

  ipcMain.handle('iconPicker:browse', async () => {
    const result = await dialog.showOpenDialog(iconPickerWindow ?? mainWindow!, {
      title: '选择应用图标',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'ico', 'webp'] }],
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths.length) return
    const src = result.filePaths[0]
    const ext = extname(src).toLowerCase()
    const dest = join(getProfileDir(loadManifest().active), `app-custom-icon${ext}`)
    copyFileSync(src, dest)
    const dataUrl = applyCustomIcon(dest)
    iconPickerWindow?.webContents.send('iconPicker:saved', dataUrl)
    iconPickerWindow?.close()
  })

  ipcMain.handle('iconPicker:saveFromDataUrl', (_e, dataUrl: string) => {
    try {
      const match = dataUrl.match(/^data:image\/([a-zA-Z+.-]+);base64,(.+)$/)
      if (!match) return
      let ext = match[1].toLowerCase()
      if (ext === 'jpeg') ext = 'jpg'
      if (ext === 'x-icon' || ext === 'vnd.microsoft.icon') ext = 'ico'
      if (ext === 'svg+xml') ext = 'svg'
      const buf = Buffer.from(match[2], 'base64')
      const dest = join(getProfileDir(loadManifest().active), `app-custom-icon.${ext}`)
      writeFileSync(dest, buf)
      applyCustomIcon(dest)
      iconPickerWindow?.close()
    } catch { /* ignore bad data */ }
  })

  ipcMain.handle('iconPicker:clearIcon', () => {
    const p = getSetting('appCustomIcon') ?? ''
    if (p) { try { unlinkSync(p) } catch {} }
    setSetting('appCustomIcon', '')
    const defaultIcon = loadFileIcon() ?? nativeImage.createFromBuffer(makeSolidPng(0x63, 0x66, 0xF1))
    mainWindow?.setIcon(defaultIcon)
    tray?.setImage(defaultIcon)
    mainWindow?.webContents.send('app:iconChanged', null)
    iconPickerWindow?.close()
  })

  ipcMain.handle('iconPicker:close', () => {
    iconPickerWindow?.close()
  })

  // 悬浮小抽屉 IPC
  ipcMain.handle('drawer:openMain', () => {
    showMainWindow('drawer')
  })
  ipcMain.handle('drawer:toggleMain', () => {
    if (mainWindow && mainWindow.isVisible()) {
      // 隐藏主窗口 → 抽屉模式
      hideMainToDrawer()
    } else {
      // 显示主窗口 → 任务栏可见，隐藏抽屉（用户主动双击悬浮抽屉）
      incDrawerWake()
      mainWindow?.setAlwaysOnTop(true)
      showMainWindow('drawer-toggle')
      mainWindow?.setAlwaysOnTop(false)
    }
  })
  ipcMain.handle('drawer:filesDropped', async (_e, paths: string[]) => {
    const items = resolveDroppedPaths(paths)
    if (!items.length) return
    openDropImportWindow(items)
  })
  let _drawerHoverTimer: ReturnType<typeof setInterval> | null = null
  let _drawerReenterTimer: ReturnType<typeof setInterval> | null = null
  ipcMain.handle('drawer:setIgnoreMouseEvents', (_e, ignore: boolean) => {
    if (drawerWindow && !drawerWindow.isDestroyed()) {
      drawerWindow.setIgnoreMouseEvents(ignore, { forward: true })
      
      if (!ignore) {
        // EXPANDED: poll to detect cursor physically leaving window bounds
        if (_drawerReenterTimer) { clearInterval(_drawerReenterTimer); _drawerReenterTimer = null }
        if (!_drawerHoverTimer) {
          _drawerHoverTimer = setInterval(() => {
            if (!drawerWindow || drawerWindow.isDestroyed()) {
              clearInterval(_drawerHoverTimer!); _drawerHoverTimer = null; return
            }
            const pt = screen.getCursorScreenPoint()
            const b = drawerWindow.getBounds()
            const isInside = pt.x >= b.x - 2 && pt.x <= (b.x + b.width + 2) && 
                             pt.y >= b.y - 2 && pt.y <= (b.y + b.height + 2)
            if (!isInside) {
              clearInterval(_drawerHoverTimer!); _drawerHoverTimer = null
              drawerWindow.webContents.send('drawer:forceLeave')
            }
          }, 200)
        }
      } else {
        // COLLAPSED: poll to detect cursor returning to peek strip area
        if (_drawerHoverTimer) { clearInterval(_drawerHoverTimer); _drawerHoverTimer = null }
        if (!_drawerReenterTimer) {
          _drawerReenterTimer = setInterval(() => {
            if (!drawerWindow || drawerWindow.isDestroyed()) {
              clearInterval(_drawerReenterTimer!); _drawerReenterTimer = null; return
            }
            const pt = screen.getCursorScreenPoint()
            const b = drawerWindow.getBounds()
            const edge = getSetting('drawerEdge') ?? 'none'
            if (edge === 'none') { clearInterval(_drawerReenterTimer!); _drawerReenterTimer = null; return }
            
            // Calculate peek strip screen rect based on edge direction
            const stripLenPct = parseInt(getSetting('drawerStripLen') ?? '50') / 100
            const stripWid = parseInt(getSetting('drawerStripWid') ?? '14')
            let sx: number, sy: number, sw: number, sh: number
            
            if (edge === 'right') {
              sw = stripWid
              sh = Math.round(b.height * stripLenPct)
              sx = b.x + b.width - stripWid
              sy = b.y + Math.round((b.height - sh) / 2)
            } else if (edge === 'left') {
              sw = stripWid
              sh = Math.round(b.height * stripLenPct)
              sx = b.x
              sy = b.y + Math.round((b.height - sh) / 2)
            } else if (edge === 'top') {
              sw = Math.round(b.width * stripLenPct)
              sh = stripWid
              sx = b.x + Math.round((b.width - sw) / 2)
              sy = b.y
            } else { // bottom
              sw = Math.round(b.width * stripLenPct)
              sh = stripWid
              sx = b.x + Math.round((b.width - sw) / 2)
              sy = b.y + b.height - stripWid
            }
            
            // Add a few pixels of tolerance for easier re-entry
            const tolerance = 4
            const isOverStrip = pt.x >= sx - tolerance && pt.x <= sx + sw + tolerance &&
                                pt.y >= sy - tolerance && pt.y <= sy + sh + tolerance
            if (isOverStrip) {
              clearInterval(_drawerReenterTimer!); _drawerReenterTimer = null
              drawerWindow.webContents.send('drawer:forceEnter')
            }
          }, 200)
        }
      }
    }
  })
  // Fallback: Chromium can't handle Windows Shell IDList drag format for .lnk shortcuts
  // → files array empty → open native file picker instead
  ipcMain.handle('drawer:openFilePicker', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'openDirectory', 'multiSelections'],
      title: '选择要导入的文件（快捷方式请选择 .lnk 文件）',
      defaultPath: app.getPath('desktop')
    })
    if (result.canceled || !result.filePaths.length) return
    const items = resolveDroppedPaths(result.filePaths)
    if (!items.length) return
    openDropImportWindow(items)
  })
  // Drag: renderer passes e.screenX/Y (CSS logical pixels) directly — avoids any
  // getCursorScreenPoint() physical-vs-logical ambiguity across DPI configurations.
  let _dragOffset: { lcx: number; lcy: number; wx: number; wy: number; ww: number; wh: number } | null = null
  ipcMain.handle('drawer:dragStart', (_e, sx: number, sy: number) => {
    if (!drawerWindow) return
    const [wx, wy] = drawerWindow.getPosition()
    const [ww, wh] = drawerWindow.getSize()
    drawerWindow.setResizable(true)
    _dragOffset = { lcx: sx, lcy: sy, wx, wy, ww, wh }
  })
  ipcMain.handle('drawer:dragMove', (_e, sx: number, sy: number) => {
    if (!drawerWindow || !_dragOffset) return
    // Use setBounds to atomically enforce position + size — prevents WM_DPICHANGED
    // from resizing the window when dragging across monitors with different DPI
    drawerWindow.setBounds({
      x: Math.round(_dragOffset.wx + sx - _dragOffset.lcx),
      y: Math.round(_dragOffset.wy + sy - _dragOffset.lcy),
      width: _dragOffset.ww,
      height: _dragOffset.wh,
    })
  })

  function snapDrawerToEdge() {
    if (!drawerWindow || drawerWindow.isDestroyed()) return
    const [ww, wh] = drawerWindow.getSize()
    let [x, y] = drawerWindow.getPosition()
    const display = screen.getDisplayNearestPoint({ x, y })
    const b = display.bounds // Use physical bounds for real edge snapping
    
    // Preference: If a collapse edge is set, snap to THAT edge specifically
    const collapseEdge = getSetting('drawerEdge') ?? 'none'
    if (collapseEdge === 'left') {
      x = b.x
    } else if (collapseEdge === 'right') {
      x = b.x + b.width - ww
    } else if (collapseEdge === 'top') {
      y = b.y
    } else if (collapseEdge === 'bottom') {
      y = b.y + b.height - wh
    } else {
      // Fallback: Snap to nearest edge
      const distLeft = x - b.x
      const distRight = (b.x + b.width) - (x + ww)
      const distTop = y - b.y
      const distBottom = (b.y + b.height) - (y + wh)
      const minDist = Math.min(distLeft, distRight, distTop, distBottom)
      if (minDist === distLeft) x = b.x
      else if (minDist === distRight) x = b.x + b.width - ww
      else if (minDist === distTop) y = b.y
      else if (minDist === distBottom) y = b.y + b.height - wh
    }

    drawerWindow.setPosition(x, y)
    setSetting('drawerX', String(x))
    setSetting('drawerY', String(y))
  }

  ipcMain.handle('drawer:dragEnd', () => {
    if (!drawerWindow || !_dragOffset) { _dragOffset = null; return }
    _dragOffset = null
    
    const snapEnabled = getSetting('drawerSnapToEdge') === 'true'
    if (snapEnabled) {
      snapDrawerToEdge()
    } else {
      const [x, y] = drawerWindow.getPosition()
      setSetting('drawerX', String(x))
      setSetting('drawerY', String(y))
    }
    drawerWindow.setResizable(false)
  })
  // Right-click → open HTML settings popup with sliders
  ipcMain.handle('drawer:showContextMenu', () => openDrawerSettings())

  // Settings popup IPC
  ipcMain.handle('drawerSettings:get', () => {
    const customIconPath = getSetting('drawerCustomIcon') ?? ''
    let accent = '#6366F1', accent2 = '#818CF8'
    try {
      const t = JSON.parse(getSetting('theme') ?? '{}')
      accent = t['accent'] ?? accent; accent2 = t['accent-2'] ?? accent2
    } catch {}
    return {
      opacity: parseFloat(getSetting('drawerOpacity') ?? '1'),
      size:    getDrawerSizeValue(),
      hasCustomIcon: !!(customIconPath && existsSync(customIconPath)),
      edge:       getSetting('drawerEdge') ?? 'none',
      snapToEdge: getSetting('drawerSnapToEdge') === 'true',
      stripLen:   parseInt(getSetting('drawerStripLen') ?? '50'),
      stripWid:   parseInt(getSetting('drawerStripWid') ?? '14'),
      accent, accent2,
    }
  })
  ipcMain.handle('drawerSettings:setStripSize', (_e, len: number, wid: number) => {
    setSetting('drawerStripLen', String(len))
    setSetting('drawerStripWid', String(wid))
    drawerWindow?.webContents.send('drawer:setStripSize', { len, wid })
  })
  ipcMain.handle('drawerSettings:setSnapToEdge', (_e, enabled: boolean) => {
    setSetting('drawerSnapToEdge', String(enabled))
    if (enabled) snapDrawerToEdge()
  })
  ipcMain.handle('drawerSettings:setEdge', (_e, dir: string) => {
    setSetting('drawerEdge', dir)
    if (getSetting('drawerSnapToEdge') === 'true') snapDrawerToEdge()
    // No position snapping — window stays wherever the user placed it;
    // the renderer applies a CSS transform to hide in the chosen direction.
    drawerWindow?.webContents.send('drawer:setEdge', dir)
  })
  ipcMain.handle('drawer:getCustomIcon', () => {
    return iconToDataUrl(getSetting('drawerCustomIcon') ?? '')
  })
  ipcMain.handle('drawer:getAccent', () => {
    try {
      const theme = JSON.parse(getSetting('theme') ?? '{}')
      return { accent: theme['accent'] ?? '#6366F1', accent2: theme['accent-2'] ?? '#818CF8' }
    } catch { return { accent: '#6366F1', accent2: '#818CF8' } }
  })
  ipcMain.handle('drawerSettings:pickCustomIcon', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? drawerSettingsWindow ?? undefined
    const result = await dialog.showOpenDialog(win!, {
      title: '选择悬浮窗图标',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg'] }],
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths.length) return
    const src  = result.filePaths[0]
    const ext  = extname(src).toLowerCase()
    const activeProfile = loadManifest().active
    const dest = join(getProfileDir(activeProfile), `custom-drawer-icon${ext}`)
    copyFileSync(src, dest)
    setSetting('drawerCustomIcon', dest)
    drawerWindow?.webContents.send('drawer:setCustomIcon', iconToDataUrl(dest))
    drawerSettingsWindow?.close()
  })
  ipcMain.handle('drawerSettings:clearCustomIcon', () => {
    const p = getSetting('drawerCustomIcon') ?? ''
    if (p) {
      try { unlinkSync(p) } catch { /* already gone */ }
      setSetting('drawerCustomIcon', '')
    }
    drawerWindow?.webContents.send('drawer:setCustomIcon', null)
  })
  ipcMain.handle('drawerSettings:setOpacity', (_e, v: number) => {
    setSetting('drawerOpacity', String(v))
    drawerWindow?.setOpacity(v)
  })
  ipcMain.handle('drawerSettings:setSize', (_e, v: number) => {
    const { w, h } = drawerSizeFromValue(v)
    setSetting('drawerSize', String(v))
    if (!drawerWindow) return
    // resizable:false on Windows prevents programmatic shrinking; temporarily lift it
    drawerWindow.setResizable(true)
    drawerWindow.setSize(w, h)
    if (getSetting('drawerSnapToEdge') === 'true') snapDrawerToEdge()
    drawerWindow.setResizable(false)
  })
  ipcMain.handle('drawerSettings:openMain', () => {
    showMainWindow('drawer-settings')
    drawerSettingsWindow?.close()
  })
  ipcMain.handle('drawerSettings:hideDrawer', () => {
    drawerWindow?.hide()
    setSetting('drawerVisible', 'false')
    tray?.setContextMenu(buildTrayMenu())
    drawerSettingsWindow?.close()
  })
  ipcMain.handle('drawerSettings:recallDrawer', () => {
    drawerSettingsWindow?.close()
    recallDrawer()
  })
  ipcMain.handle('drawerSettings:close', () => {
    drawerSettingsWindow?.close()
  })

  // 独立导入窗口
  ipcMain.handle('dropImport:getItems', () => dropImportItems)
  ipcMain.handle('dropImport:confirm', (_e, items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => {
    const added: any[] = []
    for (const item of items) {
      const result = addManualResource(item)
      if (!result.existed) {
        added.push(result.resource)
        mainWindow?.webContents.send('resource:new', result.resource)
        queueResourceContent(result.resource.id, result.resource.file_path)
      }
    }
    dropImportWindow?.close()
    return { added }
  })
  ipcMain.handle('dropImport:close', () => {
    dropImportWindow?.close()
  })

  // 悬浮窗启动策略：
  // - 'true'  → 直接显示
  // - 'false' → 不显示
  // - 未设置  → 跟随主窗口：第一次 show 时才创建并记住 'true'
  const drawerSetting = getSetting('drawerVisible')
  if (drawerSetting === 'true') {
    createDrawerWindow()
  } else if (drawerSetting !== 'false') {
    mainWindow?.once('show', () => {
      createDrawerWindow()
      setSetting('drawerVisible', 'true')
    })
  }

  const shortcutDefaults = { wake: 'Alt+Space', clipboard: 'Alt+V', pinboard: '' }
  const shortcutStartup = SHORTCUT_IDS.map(id => shortcuts.restore(id,
    getSetting(shortcutSettings[id]) ?? shortcutDefaults[id],
    getSetting(`${shortcutSettings[id]}Takeover`) === 'true'))
  if (!isSmokeTest) startClipboardPolling()

  ipcMain.handle('hotkey:get', () => normalizeAccelerator(getSetting('hotkeyWake') ?? 'Alt+Space'))
  ipcMain.handle('hotkey:status', async () => {
    for (const startup of shortcutStartup) await startup
    return { supported: process.platform === 'win32', wake: shortcuts.status('wake'), clipboard: shortcuts.status('clipboard'), pinboard: shortcuts.status('pinboard') }
  })
  ipcMain.handle('hotkey:set', (_e, accelerator: string, takeover?: boolean) => shortcuts.set('wake', accelerator, takeover))

  // 快捷面板快捷键 IPC
  ipcMain.handle('pinboard:getHotkey', () => normalizeAccelerator(getSetting('hotkeyPinboard') ?? ''))
  ipcMain.handle('pinboard:setHotkey', (_e, accelerator: string, takeover?: boolean) => shortcuts.set('pinboard', accelerator, takeover))

  // 剪贴板快捷键 IPC
  ipcMain.handle('clipboard:getHotkey', () => normalizeAccelerator(getSetting('hotkeyClipboard') ?? 'Alt+V'))
  ipcMain.handle('clipboard:setHotkey', (_e, accelerator: string, takeover?: boolean) => shortcuts.set('clipboard', accelerator, takeover))

  ipcMain.handle('clipboard:saveImage', (_e, id: number) => {
    const item = clipboardGetItem(id)
    if (!item || item.type !== 'image' || !item.image_path) return { ok: false }
    const imagesDir = join(dataDir, 'clipboard-imports')
    mkdirSync(imagesDir, { recursive: true })
    const dest = join(imagesDir, basename(item.image_path))
    copyFileSync(item.image_path, dest)
    const d = new Date(item.created_at)
    const title = `截图 ${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    const { resource, existed } = addManualResource({ type: 'image', title, file_path: dest })
    if (!existed) mainWindow?.webContents.send('resource:new', resource)
    return { ok: true, existed }
  })

  ipcMain.handle('clipboard:pin', (_e, id: number, pinned: number) => {
    clipboardTogglePin(id, pinned)
  })

  ipcMain.handle('clipboard:cleanup', (_e, olderThanMs: number) => {
    return clipboardCleanup(olderThanMs)
  })

  ipcMain.handle('clipboard:getAutoCleanDays', () => getSetting('clipboardAutoCleanDays') || '0')
  ipcMain.handle('clipboard:setAutoCleanDays', (_e, days: string) => setSetting('clipboardAutoCleanDays', days))

  // 启动 Recent Files 监听
  startMonitor(
    (entry) => {
      mainWindow?.webContents.send('resource:new', entry)
      queueResourceContent(entry.id, entry.file_path)
    },
    (event: RunningEvent) => {
      mainWindow?.webContents.send('resource:running', event)
      // 同时推送更新后的资源数据（含最新统计字段）
      if (event.resource) {
        mainWindow?.webContents.send('resource:new', event.resource)
      }
    }
  )

  if (!isSmokeTest) startDailyBookmarkSync(resources => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('resource:batch', resources)
  })

  // Run after the UI settles. This only probes stored paths and known library folders;
  // it never performs a whole-disk scan or removes user records.
  setTimeout(() => {
    checkResourceHealth().then((result) => {
      if (result.missing || result.restored) mainWindow?.webContents.send('resources:reload')
      if (result.missing || result.restored) console.log('[ResourceHealth] status changed:', result)
      setTimeout(() => {
        relocateMissingResources().then((relocation) => {
          if (relocation.relocated) mainWindow?.webContents.send('resources:reload')
          if (relocation.relocated) console.log('[ResourceHealth] relocated:', relocation)
        }).catch((error) => console.warn('[ResourceHealth] relocation failed:', error))
      }, 250)
    }).catch((error) => console.warn('[ResourceHealth] check failed:', error))
  }, 8000)

  // 自动更新检查
  if (!isSmokeTest) initAutoUpdater(mainWindow!)

  // 匿名日活心跳（静默，不影响用户体验）
  if (!isSmokeTest) initHeartbeat()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else showMainWindow('activate')
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

function normalizeAccelerator(accelerator: string): string {
  return accelerator.split('+').map(part => /^(meta|win|windows)$/i.test(part) ? 'Super' : part).join('+')
}
