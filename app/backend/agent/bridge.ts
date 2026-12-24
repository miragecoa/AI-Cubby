import { createConnection, createServer, type Server } from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { agentHome } from './connection'

// One local request per pipe connection. A pipe name is discoverable on Windows.
// Require a matching single-use marker in this user's home, with no body or credentials on disk.
const endpoint = (channel: string) => '\\\\.\\pipe\\ai-cubby-' + channel
const marker = (body: string) => join(agentHome(), '.aicubby', createHash('sha256').update(body).digest('hex') + '.pending')
const offline = { error: 'DESKTOP_REQUIRED', message: 'Open AI-Cubby, then try again.' }
const uncertain = { error: 'CHECK_RESULT', message: 'Check the result before retrying. The desktop did not confirm completion.' }
const maxBytes = 1024 * 1024

export function sendWrite(channel: string, action: string, args: unknown): Promise<Record<string, unknown>> {
  if (!/^[0-9a-f-]{36}$/.test(channel)) return Promise.resolve(offline)
  const body = JSON.stringify({ nonce: randomUUID(), action, args })
  if (Buffer.byteLength(body) > maxBytes) return Promise.resolve({ error: 'TOO_LARGE' })
  const proof = marker(body)
  try { writeFileSync(proof, '', { flag: 'wx' }) } catch { return Promise.resolve({ error: 'ACCESS_DISABLED' }) }
  return new Promise(resolve => {
    const socket = createConnection(endpoint(channel))
    let sent = false
    let response = ''
    socket.setEncoding('utf8')
    socket.setTimeout(8000, () => socket.destroy())
    socket.on('connect', () => {
      sent = true
      socket.write(body + '\n')
    })
    socket.on('data', chunk => {
      response += chunk
      if (response.length > maxBytes) socket.destroy()
    })
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      try { unlinkSync(proof) } catch { /* normally consumed by the desktop */ }
      try { resolve(JSON.parse(response)) } catch { resolve(sent ? uncertain : offline) }
    })
  })
}

export function createWriter(channel: string, execute: (action: string, args: unknown) => Promise<unknown>) {
  let listener: Server | undefined
  function stop() {
    listener?.close()
    listener = undefined
  }
  function sync(enabled: boolean) {
    if (!enabled) return stop()
    if (listener) return
    const current = createServer(socket => {
      socket.setTimeout(10000, () => socket.destroy())
      socket.on('error', () => socket.destroy())
      socket.setEncoding('utf8')
      let body = ''
      socket.on('data', async chunk => {
        body += chunk
        if (body.length > maxBytes + 1) return void socket.destroy()
        if (!body.includes('\n')) return
        socket.pause()
        try {
          if (listener !== current || !body.endsWith('\n')) return void socket.destroy()
          body = body.slice(0, -1)
          const proof = marker(body)
          const stat = lstatSync(proof)
          if (!stat.isFile() || stat.size !== 0) return void socket.destroy()
          unlinkSync(proof)
          const { action, args } = JSON.parse(body)
          const result = await execute(action, args)
          socket.end(JSON.stringify(result))
        } catch { socket.end(JSON.stringify({ error: 'WRITE_FAILED' })) }
      })
    })
    listener = current
    current.maxConnections = 12
    current.on('error', () => { if (listener === current) stop() })
    current.listen(endpoint(channel))
  }
  return { sync, stop }
}
