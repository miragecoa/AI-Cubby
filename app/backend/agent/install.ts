import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import type { AgentAction, AgentStatus } from '../../shared/agent'
import { connectionPath, readConnection, serverConfig, type Connection } from './connection'
import skill from './SKILL.md?raw'

const hash = (content: string) => createHash('sha256').update(content).digest('hex')
const skillHash = hash(skill)

function writeManagedFile(path: string, text: string, replace: boolean) {
  mkdirSync(dirname(path), { recursive: true })
  if (!replace) return writeFileSync(path, text, { flag: 'wx' })
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, text, { flag: 'wx' })
  try { renameSync(tmp, path) } catch (error) {
    unlinkSync(tmp)
    throw error
  }
}

// Never replace a same-name skill or remove edits made by its owner.
function syncSkill(home: string, dirs: string[], previous: Connection | undefined, remove: boolean) {
  let dir = home
  for (const part of dirs) {
    dir = join(dir, part)
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) return false
  }
  const path = join(dir, 'SKILL.md')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) {
    if (!remove) writeManagedFile(path, skill, false)
    return true
  }
  if (!stat.isFile() || stat.size > 64 * 1024) return false
  const current = hash(readFileSync(path, 'utf8'))
  if (current !== skillHash && current !== previous?.skillHash) return false
  if (remove) unlinkSync(path)
  else if (current !== skillHash) writeManagedFile(path, skill, true)
  return true
}

export function createAgentSettings(home: string, dbPath: string, version: string) {
  const channel = randomUUID()
  const mcpServers = { aicubby: serverConfig(join(__dirname, 'agent.js')) }
  const statePath = connectionPath(home)
  const skills = [
    ['.agents', 'skills', 'aicubby'],
    ['.gemini', 'config', 'skills', 'aicubby']
  ]
  let problem: AgentStatus['problem']

  function status(): AgentStatus {
    try {
      const saved = readConnection(home)
      const enabled = saved?.dbPath === dbPath && saved.mcpServers.aicubby.command === process.execPath &&
        saved.mcpServers.aicubby.args?.[0] === mcpServers.aicubby.args[0]
      const writeLibrary = enabled && saved?.readLibrary === true && saved.writeLibrary === true && saved.writeChannel === channel
      return {
        enabled,
        readLibrary: enabled && saved?.readLibrary === true,
        writeLibrary,
        deleteLibrary: writeLibrary && saved?.deleteLibrary === true,
        mcpConfig: enabled ? JSON.stringify({ mcpServers }, null, 2) : undefined,
        problem
      }
    } catch {
      return { enabled: false, readLibrary: false, writeLibrary: false, deleteLibrary: false, problem: 'unavailable' }
    }
  }

  function apply(action: AgentAction | 'startup'): AgentStatus {
    try {
      const saved = readConnection(home)
      if (!saved && action !== 'enable') return status()
      const remove = action === 'disable'
      // Revoke first. Even an already running MCP process rechecks the file on every call.
      if (remove) unlinkSync(statePath)
      else {
        const sameLibrary = saved?.dbPath === dbPath && saved.mcpServers.aicubby.command === process.execPath
        const keepAccess = action === 'repair' || action === 'startup'
        const writeLibrary = sameLibrary && (action === 'allow-write' || action === 'allow-delete' ||
          (keepAccess && saved?.readLibrary === true && saved.writeLibrary === true))
        const next: Connection = {
          owner: 'ai-cubby-desktop-v1', version, dbPath, mcpServers, skillHash,
          readLibrary: writeLibrary || (sameLibrary && (action === 'allow' || (keepAccess && saved?.readLibrary === true))),
          writeLibrary, writeChannel: writeLibrary ? channel : undefined,
          deleteLibrary: writeLibrary && (action === 'allow-delete' || (keepAccess && saved?.deleteLibrary === true))
        }
        if (JSON.stringify(saved) !== JSON.stringify(next)) {
          writeManagedFile(statePath, JSON.stringify(next, null, 2), !!saved)
        }
      }
      problem = undefined
      for (const dirs of skills) {
        try {
          if (!syncSkill(home, dirs, saved, remove)) problem = 'conflict'
        } catch { problem = 'unavailable' }
      }
    } catch { problem = 'unavailable' }
    return status()
  }
  return { status, apply, channel }
}
