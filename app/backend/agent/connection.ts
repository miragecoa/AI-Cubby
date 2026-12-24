import { lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// A portable installation must never carry a user's authorization to another computer.
export function agentHome(): string {
  if (process.env.AI_CUBBY_SMOKE === '1') {
    const root = process.env.AI_CUBBY_PROFILE_ROOT
    if (!root) throw new Error('Missing test profile')
    return join(root, 'agent-home')
  }
  return homedir()
}

export const connectionPath = (home: string) => join(home, '.aicubby', 'agent.json')

export function serverConfig(entry: string) {
  return {
    command: process.execPath,
    args: [entry],
    env: { ELECTRON_RUN_AS_NODE: '1' }
  }
}

export interface Connection {
  owner: 'ai-cubby-desktop-v1'
  version: string
  dbPath: string
  readLibrary: boolean
  writeLibrary?: boolean
  deleteLibrary?: boolean
  writeChannel?: string
  skillHash: string
  mcpServers: { aicubby: ReturnType<typeof serverConfig> }
}

export function readConnection(home: string): Connection | undefined {
  if (lstatSync(join(home, '.aicubby'), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Unexpected agent directory')
  const path = connectionPath(home)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.size > 64 * 1024) throw new Error('Unexpected agent file')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  if (saved?.owner !== 'ai-cubby-desktop-v1' || typeof saved.dbPath !== 'string' ||
      typeof saved.skillHash !== 'string' || !saved.mcpServers?.aicubby) throw new Error('Unknown agent file')
  return saved
}
