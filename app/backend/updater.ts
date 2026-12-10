import { app, BrowserWindow, WebContents } from 'electron'
import { net } from 'electron'
import { dirname, basename, join } from 'path'
import { existsSync, mkdirSync, createWriteStream, unlinkSync, statSync, writeFileSync } from 'fs'
import { spawn } from 'child_process'
import { once } from 'events'
import { randomUUID } from 'crypto'
import { getSetting, setSetting } from './db/queries'

// ── Timeout-aware fetch (respects system proxy via Electron net) ─────
const DEFAULT_TIMEOUT = 15_000  // 15 seconds

async function fetchWithTimeout(url: string, opts: RequestInit & { timeout?: number } = {}): Promise<Response> {
  const { timeout = DEFAULT_TIMEOUT, ...fetchOpts } = opts
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const resp = await net.fetch(url, { ...fetchOpts, signal: controller.signal } as any)
    return resp
  } finally {
    clearTimeout(timer)
  }
}

const REPO = 'miragecoa/AI-Resource-Manager'
const CHECK_INTERVAL = 4 * 60 * 60 * 1000  // 4 hours
const R2_PUBLIC_URL = 'https://download.aicubby.app'

export interface UpdateInfo {
  hasUpdate: boolean
  currentVersion: string
  remoteVersion: string
  isNewVersion: boolean        // true = new semver, false = same version re-upload
  downloadUrl: string
  assetSize: number
  assetUpdatedAt: string
}

let latestUpdateInfo: UpdateInfo | null = null
let downloadedZipPath: string | null = null

// ── Version compare ──────────────────────────────────────

function parseVersion(version: string): { core: number[]; prerelease: Array<string | number> } {
  const normalized = version.replace(/^v/i, '')
  const [corePart, prereleasePart = ''] = normalized.split('-', 2)
  const core = corePart.split('.').slice(0, 3).map(part => {
    const parsed = parseInt(part, 10)
    return Number.isFinite(parsed) ? parsed : 0
  })
  while (core.length < 3) core.push(0)
  const prerelease = prereleasePart
    ? prereleasePart.split(/[.-]/).filter(Boolean).map(part => {
      const parsed = parseInt(part, 10)
      return /^\d+$/.test(part) && Number.isFinite(parsed) ? parsed : part
    })
    : []
  return { core, prerelease }
}

function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] > pb.core[i]) return 1
    if (pa.core[i] < pb.core[i]) return -1
  }
  if (!pa.prerelease.length && pb.prerelease.length) return 1
  if (pa.prerelease.length && !pb.prerelease.length) return -1
  for (let i = 0; i < Math.max(pa.prerelease.length, pb.prerelease.length); i++) {
    const av = pa.prerelease[i]
    const bv = pb.prerelease[i]
    if (av === undefined) return -1
    if (bv === undefined) return 1
    if (typeof av === 'number' && typeof bv === 'number') {
      if (av > bv) return 1
      if (av < bv) return -1
    } else {
      const cmp = String(av).localeCompare(String(bv))
      if (cmp !== 0) return cmp > 0 ? 1 : -1
    }
  }
  return 0
}

// ── Check for updates ────────────────────────────────────

interface LatestJson {
  version: string
  tag: string
  filename: string
  size: number
  publishedAt: string
}

export function resolveUpdateChannel(
  channel?: unknown,
  savedChannel: string | null = getSetting('updateChannel')
): 'stable' | 'beta' {
  if (channel === 'beta' || channel === 'stable') return channel
  return savedChannel === 'beta' ? 'beta' : 'stable'
}

export async function checkForUpdate(channel?: 'stable' | 'beta'): Promise<UpdateInfo> {
  const currentVersion = app.getVersion()

  // Check from R2 (China-accessible, no GitHub API dependency)
  // cache: 'no-store' bypasses Electron/Chromium disk cache; ?_t= busts CDN cache
  const resolvedChannel = resolveUpdateChannel(channel)
  const manifestFile = resolvedChannel === 'beta' ? 'latest-beta.json' : 'latest.json'
  const resp = await fetchWithTimeout(
    `${R2_PUBLIC_URL}/${manifestFile}?_t=${Date.now()}`,
    { cache: 'no-store', headers: { 'User-Agent': 'AI-Resource-Manager-Updater' } }
  )
  if (!resp.ok) throw new Error(`R2 update check failed: ${resp.status}`)

  const latest = await resp.json() as LatestJson
  const isNewVersion = compareVersions(latest.version, currentVersion) > 0

  if (!isNewVersion) {
    setSetting('update_lastAssetTimestamp', latest.publishedAt)
    return noUpdate(currentVersion)
  }

  latestUpdateInfo = {
    hasUpdate: true,
    currentVersion,
    remoteVersion: latest.version,
    isNewVersion: true,
    downloadUrl: `${R2_PUBLIC_URL}/${latest.tag}/${latest.filename}`,
    assetSize: latest.size,
    assetUpdatedAt: latest.publishedAt
  }
  return latestUpdateInfo
}

function noUpdate(currentVersion: string): UpdateInfo {
  return {
    hasUpdate: false,
    currentVersion,
    remoteVersion: currentVersion,
    isNewVersion: false,
    downloadUrl: '',
    assetSize: 0,
    assetUpdatedAt: ''
  }
}

// ── Download update ──────────────────────────────────────

async function followDownload(url: string, totalSize: number, wc: WebContents | null = null): Promise<string> {
  const _dlExeDir = dirname(process.execPath)
  const appDir = app.isPackaged
    ? (process.env.LAUNCHER_EXE ? dirname(process.env.LAUNCHER_EXE)
      : basename(_dlExeDir).toLowerCase() === 'core' ? dirname(_dlExeDir)
      : _dlExeDir)
    : app.getAppPath()
  const tempDir = join(appDir, '.update-temp')
  if (!existsSync(tempDir)) mkdirSync(tempDir, { recursive: true })
  const zipPath = join(tempDir, 'update.zip')
  if (existsSync(zipPath)) unlinkSync(zipPath)

  // Use Electron net.fetch which respects system proxy settings (VPN/global proxy)
  // Timeout: 5 minutes for large downloads
  const resp = await fetchWithTimeout(`${url}?_t=${Date.now()}`, {
    cache: 'no-store',
    headers: { 'User-Agent': 'AI-Resource-Manager-Updater' },
    timeout: 5 * 60 * 1000,
  })
  if (!resp.ok) throw new Error(`Download failed: ${resp.status}`)

  const contentLen = Number(resp.headers.get('content-length')) || totalSize
  const reader = resp.body?.getReader()
  if (!reader) throw new Error('No response body')

  const ws = createWriteStream(zipPath)
  let received = 0
  let lastProgressTime = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      ws.write(Buffer.from(value))
      received += value.byteLength
      const now = Date.now()
      if (contentLen > 0 && now - lastProgressTime >= 200) {
        lastProgressTime = now
        const percent = Math.round((received / contentLen) * 100)
        if (wc && !wc.isDestroyed()) wc.send('updater:progress', percent)
      }
    }
  } finally {
    reader.releaseLock()
  }

  if (wc && !wc.isDestroyed()) wc.send('updater:progress', 100)

  await new Promise<void>((resolve, reject) => {
    ws.on('error', reject)
    ws.on('close', () => {
      // 必须在 close 事件（文件句柄完全释放）后再 stat，
      // end() 的回调在 Windows 上文件描述符可能仍持有，会导致 EPERM
      try {
        const dlSize = statSync(zipPath).size
        if (contentLen > 0 && Math.abs(dlSize - contentLen) > 1024) {
          unlinkSync(zipPath)
          return reject(new Error(`Size mismatch: expected ${contentLen}, got ${dlSize}`))
        }
        resolve()
      } catch (e) {
        reject(e)
      }
    })
    ws.end()
  })

  return zipPath
}

/** 强制拉取最新 Release（无视版本号），下载并应用 */
export async function forceUpdate(wc: WebContents | null = null, channel?: 'stable' | 'beta'): Promise<void> {
  const resolvedChannel = resolveUpdateChannel(channel)
  const manifestFile = resolvedChannel === 'beta' ? 'latest-beta.json' : 'latest.json'
  const resp = await fetchWithTimeout(
    `${R2_PUBLIC_URL}/${manifestFile}?_t=${Date.now()}`,
    { cache: 'no-store', headers: { 'User-Agent': 'AI-Resource-Manager-Updater' } }
  )
  if (!resp.ok) throw new Error(`R2 fetch failed: ${resp.status}`)
  const latest = await resp.json() as LatestJson
  const downloadUrl = `${R2_PUBLIC_URL}/${latest.tag}/${latest.filename}`
  downloadedZipPath = await followDownload(downloadUrl, latest.size, wc)
  await applyAndRestart()
}

export async function downloadUpdate(wc: WebContents | null): Promise<string> {
  if (!latestUpdateInfo?.hasUpdate) throw new Error('No update available')

  const zipPath = await followDownload(latestUpdateInfo.downloadUrl, latestUpdateInfo.assetSize, wc)

  // Save timestamp so we know this version/asset was processed
  setSetting('update_lastAssetTimestamp', latestUpdateInfo.assetUpdatedAt)

  downloadedZipPath = zipPath
  return zipPath
}

// ── Apply and restart ────────────────────────────────────

export async function applyAndRestart(): Promise<void> {
  if (!downloadedZipPath || !existsSync(downloadedZipPath)) {
    throw new Error('No downloaded update to apply')
  }

  // If running via the launcher stub, LAUNCHER_EXE points to the root launcher.
  // Use that as the app root and restart target so autostart / update paths stay correct.
  const launcherExe = process.env.LAUNCHER_EXE
  const _exeDir  = dirname(process.execPath)
  const appDir  = app.isPackaged
    ? (launcherExe ? dirname(launcherExe)
      : basename(_exeDir).toLowerCase() === 'core' ? dirname(_exeDir)
      : _exeDir)
    : app.getAppPath()
  const exePath = app.isPackaged
    ? (launcherExe ?? process.execPath)
    : join(appDir, 'AI资源管家.exe')
  const pid = process.pid

  // Write updater .cmd that uses only built-in Windows commands (no PowerShell).
  // Uses tar (built into Win10+) for zip extraction and tasklist for process wait.
  const tempDir = dirname(downloadedZipPath)
  const batPath = join(tempDir, 'update.cmd')
  const runId = randomUUID()
  const readyPath = join(tempDir, `update-started-${runId}.txt`)
  const cancelPath = join(tempDir, `update-cancelled-${runId}.txt`)

  // Windows environment values preserve Unicode without a console code page.
  writeFileSync(batPath, [
    '@echo off',
    'echo [%date% %time%] Updater started > "%~dp0update.log"',
    'if exist "%AI_CUBBY_UPDATE_CANCEL%" exit /b 1',
    'echo started> "%AI_CUBBY_UPDATE_READY%"',
    '',
    `echo [%date% %time%] Waiting for PID ${pid} >> "%~dp0update.log"`,
    `:waitloop`,
    'if exist "%AI_CUBBY_UPDATE_CANCEL%" exit /b 1',
    `tasklist /FI "PID eq ${pid}" 2>nul | find "${pid}" >nul`,
    `if not errorlevel 1 (`,
    `  timeout /t 1 /nobreak >nul`,
    `  goto waitloop`,
    `)`,
    'echo [%date% %time%] Process exited >> "%~dp0update.log"',
    '',
    'echo [%date% %time%] Extracting update >> "%~dp0update.log"',
    'set "ZIPPATH=%AI_CUBBY_UPDATE_ZIP%"',
    'set "APPDIR=%AI_CUBBY_UPDATE_APP%"',
    'set "EXEPATH=%AI_CUBBY_UPDATE_EXE%"',
    'tar -xf "%ZIPPATH%" -C "%APPDIR%" >> "%~dp0update.log" 2>&1',
    'echo [%date% %time%] tar exited with code %ERRORLEVEL% >> "%~dp0update.log"',
    'if %ERRORLEVEL% neq 0 (',
    '  echo [%date% %time%] Extraction failed >> "%~dp0update.log"',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'echo [%date% %time%] Restarting app >> "%~dp0update.log"',
    'start "" "%EXEPATH%"',
    'echo [%date% %time%] Done >> "%~dp0update.log"',
    '',
    'del "%ZIPPATH%" 2>nul',
  ].join('\r\n') + '\r\n')

  // START gives the installer its own console so it survives app exit without DETACHED_PROCESS.
  const deadline = Date.now() + 10_000
  const child = spawn(process.env.ComSpec || 'cmd.exe', [
    '/d', '/v:off', '/c', 'start "" /min cmd.exe /d /v:off /c update.cmd',
  ], {
    cwd: tempDir,
    env: { ...process.env, AI_CUBBY_UPDATE_ZIP: downloadedZipPath,
      AI_CUBBY_UPDATE_APP: appDir, AI_CUBBY_UPDATE_EXE: exePath,
      AI_CUBBY_UPDATE_READY: readyPath, AI_CUBBY_UPDATE_CANCEL: cancelPath },
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
  })
  try {
    const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(10_000) })
    if (code !== 0) throw new Error(`Failed to start updater (exit code: ${code})`)
    while (!existsSync(readyPath)) {
      if (Date.now() >= deadline) throw new Error('Updater did not confirm startup within 10 seconds')
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  } catch (error) {
    // A late installer must not proceed after the app has reported startup failure.
    writeFileSync(cancelPath, 'cancelled', 'utf8')
    if (child.exitCode === null) child.kill()
    throw error
  }
  app.quit()
}

// ── Changelog ────────────────────────────────────────────

export interface ReleaseNote {
  tag: string
  name: string
  body: string
  publishedAt: string
}

export async function getChangelog(retries = 2): Promise<ReleaseNote[]> {
  // Try R2 first: accessible in China without VPN, avoids GitHub API proxy issues.
  // changelog.json is generated and uploaded to R2 by the release workflow.
  try {
    const resp = await fetchWithTimeout(
      `${R2_PUBLIC_URL}/changelog.json?_t=${Date.now()}`,
      { cache: 'no-store', headers: { 'User-Agent': 'AI-Resource-Manager-Updater' }, timeout: 10_000 }
    )
    if (resp.ok) return await resp.json() as ReleaseNote[]
  } catch (e: any) {
    console.warn('[Updater] R2 changelog fetch failed, falling back to GitHub API:', e.message)
  }

  // Fallback: GitHub API (requires working connection to github.com)
  let lastErr: Error | null = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetchWithTimeout(
        `https://api.github.com/repos/${REPO}/releases?per_page=15`,
        { headers: { 'User-Agent': 'AI-Resource-Manager-Updater' }, timeout: 10_000 }
      )
      if (!resp.ok) throw new Error(`GitHub API error: ${resp.status}`)
      const releases = await resp.json() as any[]
      return releases.map((r: any) => ({
        tag: (r.tag_name || '').replace(/^v/, ''),
        name: r.name || r.tag_name || '',
        body: (r.body || '').trim(),
        publishedAt: r.published_at || '',
      }))
    } catch (e: any) {
      lastErr = e
      if (attempt < retries) {
        console.warn(`[Updater] getChangelog attempt ${attempt + 1} failed, retrying in 2s:`, e.message)
        await new Promise(r => setTimeout(r, 2000))
      }
    }
  }
  throw lastErr!
}

// ── Skip version ─────────────────────────────────────────

export function skipUpdate(): void {
  if (!latestUpdateInfo) return
  // Store both version and timestamp to uniquely identify what was skipped
  setSetting('update_skippedVersion', latestUpdateInfo.remoteVersion)
  setSetting('update_skippedTimestamp', latestUpdateInfo.assetUpdatedAt)
}

// ── Pending update (for recovering missed IPC notifications) ─────────────────

export function getPendingUpdate(): UpdateInfo | null {
  if (!latestUpdateInfo?.hasUpdate) return null
  const skippedVer = getSetting('update_skippedVersion')
  const skippedTs  = getSetting('update_skippedTimestamp')
  if (skippedVer === latestUpdateInfo.remoteVersion && skippedTs === latestUpdateInfo.assetUpdatedAt) return null
  return latestUpdateInfo
}

// ── Auto-update scheduler ────────────────────────────────

export function initAutoUpdater(mainWindow: BrowserWindow): void {
  const doCheck = async () => {
    try {
      const autoUpdate = getSetting('autoUpdate')
      if (autoUpdate === 'false') return

      const info = await checkForUpdate()
      if (!info.hasUpdate) return

      // Check if user skipped this exact version+timestamp
      const skippedVer = getSetting('update_skippedVersion')
      const skippedTs = getSetting('update_skippedTimestamp')
      if (skippedVer === info.remoteVersion && skippedTs === info.assetUpdatedAt) return

      // Notify renderer about available update
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:update-available', info)
      }
    } catch (e) {
      console.warn('[Updater] Auto-check failed:', e)
    }
  }

  // First check after 10s
  setTimeout(doCheck, 10_000)
  // Then every 4 hours
  setInterval(doCheck, CHECK_INTERVAL)
}
