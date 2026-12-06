import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { win32 } from 'node:path'
import { isAutoImportBlockedFile, isGuiExe } from '../disk-scan'
import { isUNC } from '../utils/fs-safe'

const execFileAsync = promisify(execFile)
const APP_ID = /^[A-Za-z0-9._-]+![A-Za-z0-9._-]+$/

export interface InstalledApp {
  title: string
  filePath: string
  targetPath: string
  appId?: string
}

export const INSTALLED_APPS_SCRIPT = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$rows = [System.Collections.Generic.List[object]]::new()
$names = @{}
try { Get-StartApps -ErrorAction Stop | ForEach-Object { $names[$_.AppID] = $_.Name } } catch {}
Get-AppxPackage -ErrorAction SilentlyContinue | Where-Object { !$_.IsFramework -and !$_.IsResourcePackage } | ForEach-Object {
  $package = $_
  try {
    $manifest = Get-AppxPackageManifest -Package $package.PackageFullName -ErrorAction Stop
    foreach ($entry in $manifest.Package.Applications.Application) {
      $id = $package.PackageFamilyName + '!' + $entry.Id
      if (!$names.ContainsKey($id) -or $entry.VisualElements.AppListEntry -eq 'none') { continue }
      if ([string]$entry.Executable -notmatch '(?i)\.exe$') { continue }
      $rows.Add([pscustomobject]@{ title=$names[$id]; targetPath=(Join-Path $package.InstallLocation $entry.Executable); appId=$id })
    }
  } catch {}
}
$menus = @(
  [Environment]::GetFolderPath('Programs'),
  [Environment]::GetFolderPath('CommonPrograms')
)
$roots = @($menus) + @(
  [Environment]::GetFolderPath('DesktopDirectory'),
  [Environment]::GetFolderPath('CommonDesktopDirectory')
) | Where-Object { $_ } | Select-Object -Unique
$shell = New-Object -ComObject WScript.Shell
foreach ($root in $roots) {
  Get-ChildItem -LiteralPath $root -Filter '*.lnk' -File -Recurse:($menus -contains $root) -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $link = $shell.CreateShortcut($_.FullName)
      if ($link.TargetPath -match '(?i)\.exe$') {
        $rows.Add([pscustomobject]@{ title=$_.BaseName; targetPath=$link.TargetPath; shortcutPath=$_.FullName; arguments=$link.Arguments })
      }
    } catch {}
  }
}
ConvertTo-Json -InputObject @($rows.ToArray()) -Compress -Depth 3
`

export function parseInstalledApps(raw: string): InstalledApp[] {
  const values: unknown = JSON.parse(raw.replace(/^\uFEFF/, '').trim() || '[]')
  if (!Array.isArray(values)) throw new Error('Invalid installed-application inventory')
  const apps = new Map<string, InstalledApp>()
  for (const value of values) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    if (typeof row.title !== 'string' || !row.title.trim() || typeof row.targetPath !== 'string') continue
    const targetPath = win32.normalize(row.targetPath)
    if (!win32.isAbsolute(targetPath) || isUNC(targetPath) || !/\.exe$/i.test(targetPath)) continue
    if (isAutoImportBlockedFile(targetPath) || /^(?:unins.*|setup|install|installer|update|updater|crashpad_handler)\.exe$/i.test(win32.basename(targetPath))) continue
    const appId = typeof row.appId === 'string' && APP_ID.test(row.appId) ? row.appId : undefined
    if (row.appId && !appId) continue
    // Distinct shortcuts can launch different apps through the same EXE (for example PWAs).
    const hasArguments = typeof row.arguments === 'string' && !!row.arguments.trim()
    const shortcut = hasArguments ? row.shortcutPath : undefined
    if (hasArguments && (typeof shortcut !== 'string' || !win32.isAbsolute(shortcut) || isUNC(shortcut) || !/\.lnk$/i.test(shortcut))) continue
    const filePath = typeof shortcut === 'string' ? win32.normalize(shortcut) : targetPath
    const key = filePath.toLowerCase()
    if (!apps.has(key)) apps.set(key, { title: row.title.trim(), filePath, targetPath, appId })
  }
  return [...apps.values()]
}

export async function discoverInstalledApps(signal?: AbortSignal): Promise<InstalledApp[]> {
  if (process.platform !== 'win32') return []
  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(INSTALLED_APPS_SCRIPT, 'utf16le').toString('base64'),
  ], { timeout: 30_000, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, signal })
  const candidates = parseInstalledApps(stdout)
  const apps: InstalledApp[] = []
  for (const candidate of candidates) {
    if (signal?.aborted) break
    // A registered package entry remains launchable even when its EXE cannot be read directly.
    if (isOwnApplication(candidate.targetPath)) continue
    if (candidate.appId || (!/[\\/]windowsapps[\\/]/i.test(candidate.targetPath) && await isGuiExe(candidate.targetPath))) apps.push(candidate)
  }
  return apps
}

function isOwnApplication(targetPath: string): boolean {
  const target = targetPath.toLowerCase()
  return [process.execPath, process.env?.LAUNCHER_EXE].some(path => path && win32.normalize(path).toLowerCase() === target)
}

export function isIgnoredPackage(app: InstalledApp, ignoredPaths: string[]): boolean {
  if (!app.appId) return false
  const family = app.appId.split('!')[0].toLowerCase()
  const executable = app.targetPath.replace(/\\/g, '/').toLowerCase().split('/windowsapps/')[1]?.split('/').slice(1).join('/')
  if (!executable) return false
  return ignoredPaths.some(path => {
    const parts = path.replace(/\\/g, '/').toLowerCase().split('/windowsapps/')[1]?.split('/')
    const identity = parts?.[0].split('_')
    return !!parts && !!identity && identity.length >= 5 && `${identity.slice(0, -4).join('_')}_${identity.at(-1)}` === family
      && parts.slice(1).join('/') === executable
  })
}

export function launchRegisteredApp(appId: string): Promise<void> {
  if (!APP_ID.test(appId)) return Promise.reject(new Error('Invalid Windows application ID'))
  return new Promise((resolve, reject) => {
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], { windowsHide: true, detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}
