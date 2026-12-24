// Starts the real thing: entrypoint.sh with TrailBase and our module, in a container when
// SERVER_IMAGE is set, otherwise straight from this checkout (TRAIL names the binary). The
// mail server, the AI provider and the "internet" are small stand-ins on this machine.

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ServerSession, getServerInfo, register } from '@quell-feed/core/server.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IMAGE = process.env.SERVER_IMAGE
const TRAIL = process.env.TRAIL || path.join(ROOT, '.cache/trail')

export const PASSWORD = 'correct horse battery'
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function freePort() {
  return new Promise(resolve => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

export async function until(check, what, ms = 20000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const result = await check()
    if (result) return result
    await sleep(100)
  }
  throw new Error(`timed out waiting for ${what}`)
}

/** An SMTP server that accepts everything and keeps it. */
export async function startMail() {
  const mails = []
  const server = net.createServer(socket => {
    let data = null
    let buffer = ''
    let to = ''
    socket.on('error', () => {})
    socket.write('220 test\r\n')
    socket.on('data', bytes => {
      buffer += bytes
      let end
      while ((end = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (data !== null) {
          if (line === '.') {
            const text = data
              .replace(/=\n/g, '')
              .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
            mails.push({ to, text })
            data = null
            socket.write('250 ok\r\n')
          } else data += `${line}\n`
        } else if (/^DATA/i.test(line)) {
          data = ''
          socket.write('354 go\r\n')
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n')
        else {
          to = /^RCPT TO:<(.*?)>/i.exec(line)?.[1] || to
          socket.write('250 ok\r\n')
        }
      }
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    port: server.address().port,
    mails,
    next: to => until(() => mails.findLast(mail => mail.to === to), `a mail to ${to}`),
    stop: () => server.close(),
  }
}

/** A website whose answers the test writes itself. */
export async function startSite(handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    stop: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

export async function startServer(env = {}) {
  const port = await freePort()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quell-'))
  const baseUrl = `http://127.0.0.1:${port}`
  const settings = {
    PUBLIC_URL: baseUrl,
    ADDRESS: `127.0.0.1:${port}`,
    MAIL_FROM: 'quell@example.com',
    SMTP_ENCRYPTION: 'none',
    ...env,
  }
  const log = path.join(dir, 'server.log')
  const out = fs.openSync(log, 'w')
  const name = `quell-test-${port}`
  let child

  if (IMAGE) {
    fs.mkdirSync(path.join(dir, 'data'), { mode: 0o777 })
    fs.chmodSync(path.join(dir, 'data'), 0o777)
    const vars = Object.entries(settings).flatMap(([key, value]) => ['-e', `${key}=${value}`])
    const mount = ['-v', `${dir}/data:/data`]
    child = spawn('docker', ['run', '--rm', '--name', name, '--network', 'host', ...mount, ...vars, IMAGE], {
      stdio: ['ignore', out, out],
    })
  } else {
    const app = path.join(dir, 'app')
    fs.mkdirSync(path.join(app, 'wasm'), { recursive: true })
    fs.copyFileSync(
      path.join(ROOT, 'guest/target/wasm32-wasip2/release/quell_server.wasm'),
      path.join(app, 'wasm/quell_server.wasm'),
    )
    // TrailBase's own pages, e.g. for a new password. Only its container image has them.
    fs.copyFileSync(path.join(ROOT, '.cache/auth_ui.wasm'), path.join(app, 'wasm/auth_ui.wasm'))
    fs.cpSync(path.join(ROOT, 'migrations'), path.join(app, 'migrations'), { recursive: true })
    const web = path.join(ROOT, '../mobile/dist-web')
    if (fs.existsSync(web)) fs.symlinkSync(web, path.join(app, 'web'))
    child = spawn(path.join(ROOT, 'entrypoint.sh'), {
      stdio: ['ignore', out, out],
      env: { PATH: process.env.PATH, APP_DIR: app, DEPOT: path.join(dir, 'data'), TRAIL, ...settings },
    })
  }

  const readLog = () => fs.readFileSync(log, 'utf8')
  const exited = new Promise(resolve => child.on('exit', resolve))
  const server = {
    baseUrl,
    readLog,
    async stop() {
      if (IMAGE) {
        try {
          execFileSync('docker', ['stop', '-t', '2', name], { stdio: 'ignore' })
        } catch {
          // Gone already.
        }
      } else child.kill()
      await exited
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // The container's files belong to its own user. They stay in the temporary folder.
      }
    },
  }
  const state = await Promise.race([
    exited.then(() => 'exited'),
    until(() => getServerInfo(baseUrl).catch(() => null), 'the server', 60000).catch(() => 'silent'),
  ])
  if (state === 'exited' || state === 'silent') {
    const reason = readLog().slice(-3000)
    await server.stop()
    throw new Error(`the server did not start (${state}):\n${reason}`)
  }
  return server
}

/** What the admin does in TrailBase's interface, through the same endpoints. */
export async function signInAdmin(server) {
  const password = /password: '([^']+)'/.exec(server.readLog())?.[1]
  const response = await fetch(`${server.baseUrl}/api/auth/v1/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@localhost', password }),
  })
  const tokens = await response.json()
  const call = (endpoint, json) =>
    fetch(`${server.baseUrl}/api/_admin/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokens.auth_token}`,
        'CSRF-Token': tokens.csrf_token,
      },
      body: JSON.stringify(json),
    })
  return {
    password,
    createUser: email => call('user', { email, password: PASSWORD, verified: true, admin: false }),
    query: query => call('query', { query }),
    approve: email => call('query', { query: `UPDATE access SET approved = 1 WHERE email = '${email}'` }),
  }
}

export const linkIn = (mail, part) =>
  [...mail.text.matchAll(/https?:\/\/[^\s"'<>]+/g)].map(match => match[0]).find(link => link.includes(part))

/** Registers, follows the link in the mail and signs in. */
export async function newUser(server, mail, email) {
  await register(server.baseUrl, email, PASSWORD)
  await fetch(linkIn(await mail.next(email), 'verify_email'), { redirect: 'manual' })
  return ServerSession.login(server.baseUrl, email, PASSWORD)
}
