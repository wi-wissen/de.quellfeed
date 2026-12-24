import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServerSession, getServerInfo, register, requestPasswordReset } from '@quell-feed/core/server.js'
import { removeFromServer, saveToServer, syncWithServer } from '@quell-feed/core/serverSync.js'
import {
  PASSWORD,
  linkIn,
  newUser,
  signInAdmin,
  sleep,
  startMail,
  startServer,
  startSite,
} from './harness.mjs'

const code = promise =>
  promise.then(
    () => 'ok',
    err => err.message,
  )

let mail
beforeAll(async () => {
  mail = await startMail()
})
afterAll(() => mail.stop())

const mailSettings = () => ({ SMTP_HOST: '127.0.0.1', SMTP_PORT: mail.port })

function article(url, fields = {}) {
  return {
    url,
    title: `Title of ${url}`,
    isSaved: true,
    isRead: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...fields,
  }
}

describe('an open server', () => {
  let server
  let provider
  let site
  let anna
  let ben
  const asked = []

  beforeAll(async () => {
    provider = await startSite(async (req, res) => {
      let body = ''
      for await (const part of req) body += part
      asked.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) })
      if (body.includes('please fail')) return res.writeHead(401).end('{"error":"key sk-secret is wrong"}')
      if (!JSON.parse(body).stream) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ choices: [{ message: { content: 'Hello' } }] }))
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const word of ['One', ' two', ' three']) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`)
        await sleep(250)
      }
      res.end('data: [DONE]\n\n')
    })
    site = await startSite((req, res) => {
      if (req.url === '/moved') return res.writeHead(302, { location: '/page' }).end()
      if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end()
      if (req.url === '/image') return res.writeHead(200, { 'content-type': 'image/png' }).end('x')
      if (req.url === '/huge') {
        res.writeHead(200, { 'content-type': 'text/html' })
        return res.end(Buffer.alloc(9 * 1024 * 1024, 65))
      }
      if (req.url === '/gone') return res.writeHead(410, { 'content-type': 'text/html' }).end('gone')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'a=b' })
      res.end(`<h1>Größe</h1>${JSON.stringify(req.headers)}`)
    })
    server = await startServer({
      ...mailSettings(),
      SIGNUP: 'open',
      AI_BASE_URL: provider.url,
      AI_API_KEY: 'sk-secret "quoted\\"',
      AI_MODEL: 'model-of-the-operator',
      AI_DAILY_LIMIT: 4,
      ALLOW_PRIVATE_HOSTS: 'true',
    })
    ;[anna, ben] = await Promise.all([
      newUser(server, mail, 'anna@example.com'),
      newUser(server, mail, 'ben@example.com'),
    ])
  })
  afterAll(async () => {
    await server?.stop()
    provider.stop()
    site.stop()
  })

  it('introduces itself', async () => {
    expect(await getServerInfo(server.baseUrl)).toEqual({ signup: 'open', ai: true })
  })

  it('lets nobody in before the address is confirmed', async () => {
    await register(server.baseUrl, 'carl@example.com', PASSWORD)
    expect(await code(ServerSession.login(server.baseUrl, 'carl@example.com', PASSWORD))).toBe('unauthorized')

    const link = linkIn(await mail.next('carl@example.com'), 'verify_email')
    const answer = await fetch(link, { redirect: 'manual' })
    expect(answer.status).toBe(303)
    expect(answer.headers.get('location')).toMatch(/^\/confirmed\?/)

    const session = await ServerSession.login(server.baseUrl, 'carl@example.com', PASSWORD)
    expect(await session.getMe()).toEqual({ email: 'carl@example.com', approved: true, ai: true })
  })

  it('turns down short passwords and wrong ones', async () => {
    expect(await code(register(server.baseUrl, 'dora@example.com', 'short'))).toBe('password_rejected')
    expect(await code(ServerSession.login(server.baseUrl, 'anna@example.com', 'wrong wrong wrong'))).toBe(
      'unauthorized',
    )
  })

  it('sends a mail to someone who forgot the password', async () => {
    await requestPasswordReset(server.baseUrl, 'ben@example.com')
    const link = await (async () => {
      for (let i = 0; i < 50; i++) {
        const hit = mail.mails
          .filter(m => m.to === 'ben@example.com')
          .map(m => linkIn(m, 'reset_password'))
          .find(Boolean)
        if (hit) return hit
        await sleep(100)
      }
    })()
    expect(link).toContain(`${server.baseUrl}/`)
    const token = new URL(link).searchParams.values().next().value
    const answer = await fetch(`${server.baseUrl}/api/auth/v1/reset_password/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: 'a brand new one',
        password_repeat: 'a brand new one',
        password_reset_token: token,
      }),
    })
    expect(answer.ok).toBe(true)
    ben = await ServerSession.login(server.baseUrl, 'ben@example.com', 'a brand new one')
    expect((await ben.getMe()).email).toBe('ben@example.com')
  })

  it('carries a library from one device to the other and back', async () => {
    const feed = {
      url: 'https://example.com/feed',
      title: 'Example',
      filterPrompt: 'no sports',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const first = await syncWithServer(
      {
        feeds: [{ id: 'f', ...feed }],
        articles: [article('https://example.com/ä?a=1&b=2', { feedId: 'f' })],
        tombstones: {},
      },
      anna,
    )
    expect(first.pushed).toBe(2)

    const second = await syncWithServer({}, anna)
    expect(second.feeds[0]).toMatchObject({ title: 'Example', filterPrompt: 'no sports' })
    expect(second.articles[0]).toMatchObject({ url: 'https://example.com/ä?a=1&b=2', isSaved: true })

    // The other device reads it, the first one hears of it.
    const now = new Date().toISOString()
    await syncWithServer(
      { ...second, articles: [{ ...second.articles[0], isRead: true, updatedAt: now }] },
      anna,
    )
    const third = await syncWithServer(first, anna)
    expect(third.articles[0].isRead).toBe(true)
    expect((await syncWithServer(third, anna)).pushed).toBe(0)
  })

  it('keeps every article when many devices write at once', async () => {
    const urls = Array.from({ length: 4 }, (_, i) => `https://example.com/parallel/${i}`)
    const sessions = await Promise.all(
      urls.map(() => ServerSession.login(server.baseUrl, 'anna@example.com', PASSWORD)),
    )
    await Promise.all(urls.map((url, i) => saveToServer(sessions[i], { url, title: url })))
    const { articles } = await syncWithServer({}, anna)
    expect(articles.map(a => a.url)).toEqual(expect.arrayContaining(urls))
  })

  it('turns down a write that is based on an old state, completely', async () => {
    const { rev } = await anna.pullLibrary()
    await anna.pushLibrary(rev, [])
    const url = 'https://example.com/stale'
    expect(await code(anna.pushLibrary(rev, [{ kind: 'article', url, body: {} }]))).toBe('conflict')
    expect((await anna.pullLibrary()).items.some(item => item.url === url)).toBe(false)
  })

  it('takes a large library in pieces', async () => {
    const many = Array.from({ length: 1000 }, (_, i) =>
      article(`https://example.com/many/${i}`, { description: 'x'.repeat(280) }),
    )
    await syncWithServer({ feeds: [], articles: many, tombstones: {} }, ben)
    const { articles } = await syncWithServer({}, ben)
    expect(articles).toHaveLength(1000)
  })

  it.each([
    ['another kind', { kind: 'user', url: 'https://example.com/', body: {} }],
    ['another scheme', { kind: 'article', url: 'javascript:alert(1)', body: {} }],
    ['something that is no object', { kind: 'article', url: 'https://example.com/', body: 'text' }],
    [
      'body and grave at once',
      { kind: 'article', url: 'https://example.com/', body: {}, deleted: '2026-01-01' },
    ],
    ['a novel in the body', { kind: 'article', url: 'https://example.com/', body: { a: 'x'.repeat(70000) } }],
  ])('stores nothing that is not an item: %s', async (_, item) => {
    const { rev } = await anna.pullLibrary()
    expect(await code(anna.pushLibrary(rev, [item]))).toBe('request_failed')
  })

  it('shows nobody the library of someone else', async () => {
    await saveToServer(anna, { url: 'https://example.com/only-anna', title: 'Secret' })
    const { items } = await ben.pullLibrary()
    expect(items.some(item => item.url === 'https://example.com/only-anna')).toBe(false)
  })

  it('stores a page, replaces it, and deletes it with the article', async () => {
    const url = 'https://example.com/paywalled'
    await saveToServer(anna, { url, title: 'Paywalled' })
    await anna.putSnapshot(url, '<p>old</p>')
    await anna.putSnapshot(url, `<p>Größe 🐋 ${'long '.repeat(50000)}</p>`)

    const { snapshots } = await syncWithServer({}, anna)
    const id = snapshots.get(url)
    expect(await anna.getSnapshot(id)).toMatch(/^<p>Größe 🐋 long /)
    expect(await code(ben.getSnapshot(id))).toBe('forbidden')
    const file = `${server.baseUrl}/api/records/v1/snapshot/${id}/file/page`
    expect((await fetch(file)).ok).toBe(false)

    await removeFromServer(anna, url)
    expect((await anna.pullLibrary()).snapshots.some(([saved]) => saved === url)).toBe(false)
    expect(await code(anna.getSnapshot(id))).not.toBe('ok')
  })

  it('lets nobody store a page in the name of someone else', async () => {
    const owner = JSON.parse(Buffer.from((await anna.getToken()).split('.')[1], 'base64url')).sub
    const page = { name: 'p', filename: 'p.html', content_type: 'text/plain', data: 'eA==' }
    const answer = ben.request('/api/records/v1/snapshot', {
      method: 'POST',
      json: { owner, url: 'https://example.com/x', page },
    })
    expect(await code(answer)).toBe('forbidden')
  })

  it('passes the AI on as it speaks, with the key and model of the operator', async () => {
    const answer = await fetch(`${server.baseUrl}/quell/ai/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await anna.getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'expensive',
        stream: true,
        max_tokens: 999999,
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    })
    expect(answer.headers.get('content-type')).toContain('text/event-stream')
    const times = []
    let text = ''
    for await (const part of answer.body) {
      times.push(Date.now())
      text += Buffer.from(part)
    }
    expect(text).toContain('three')
    expect(times.at(-1) - times[0]).toBeGreaterThan(300)
    expect(asked.at(-1)).toMatchObject({
      url: '/chat/completions',
      auth: 'Bearer sk-secret "quoted\\"',
      body: { model: 'model-of-the-operator', max_tokens: 16000 },
    })
  })

  it('counts AI requests per person and keeps the provider to itself', async () => {
    const ask = (session, content = 'Hi') =>
      session.requestJson('/quell/ai/chat/completions', {
        method: 'POST',
        json: { messages: [{ role: 'user', content }] },
      })
    const failed = await fetch(`${server.baseUrl}/quell/ai/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await ben.getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'please fail' }] }),
    })
    expect([failed.status, await failed.text()]).toEqual([502, 'ai_failed'])

    for (let i = 0; i < 3; i++) await ask(ben)
    expect(await code(ask(ben))).toBe('rate_limited')
    expect(await code(ask(anna))).toBe('ok')
  })

  it('fetches pages for the web app', async () => {
    const page = await anna.fetchPage(`${site.url}/moved`, { Accept: 'text/html' })
    expect(page.status).toBe(200)
    expect(page.data).toContain('Größe')
    expect(page.data).toContain('"accept":"text/html"')
    // Who asked stays here.
    expect(page.data.toLowerCase()).not.toMatch(/authorization|bearer|cookie/)
    expect((await anna.fetchPage(`${site.url}/gone`)).status).toBe(410)
    for (const path of ['/loop', '/huge'])
      expect(await code(anna.fetchPage(site.url + path))).toBe('server_error')
    expect(await code(anna.fetchPage(`${site.url}/image`))).toBe('request_failed')
  })

  it('hands out fetched pages so that they cannot run as ours', async () => {
    const answer = await anna.request(`/quell/fetch?url=${encodeURIComponent(site.url)}`)
    expect(answer.headers.get('content-type')).toContain('text/plain')
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    expect(answer.headers.get('content-security-policy')).toContain('sandbox')
    expect(answer.headers.get('set-cookie')).toBeNull()
  })

  it.each(['/quell/me', '/quell/library', '/quell/fetch?url=https://example.com'])(
    'asks for a login: %s',
    async path => {
      expect((await fetch(server.baseUrl + path)).status).toBe(401)
      const cookie = { Cookie: `auth_token=${await anna.getToken()}` }
      expect((await fetch(server.baseUrl + path, { headers: cookie })).status).toBe(401)
    },
  )

  it('forgets a session after signing out', async () => {
    const session = await ServerSession.login(server.baseUrl, 'anna@example.com', PASSWORD)
    await session.logout()
    const again = new ServerSession({ baseUrl: server.baseUrl, refreshToken: session.refreshToken })
    expect(await code(again.getMe())).toBe('unauthorized')
  })

  it('writes neither keys nor passwords into its log', () => {
    expect(server.readLog()).not.toContain('sk-secret')
    expect(server.readLog()).not.toContain(PASSWORD)
  })
})

describe('a server with approval', () => {
  let server
  beforeAll(async () => {
    server = await startServer({
      ...mailSettings(),
      SIGNUP: 'approval',
      AI_BASE_URL: 'http://127.0.0.1:1',
      AI_API_KEY: 'k',
      AI_MODEL: 'm',
    })
  })
  afterAll(() => server?.stop())

  it('lets people in one by one', async () => {
    const [emma, finn] = await Promise.all([
      newUser(server, mail, 'emma@example.com'),
      newUser(server, mail, 'finn@example.com'),
    ])
    expect((await emma.getMe()).approved).toBe(false)
    await finn.getMe()

    const url = 'https://example.com/'
    expect(await code(emma.pullLibrary())).toBe('not_approved')
    expect(await code(emma.pushLibrary(0, []))).toBe('not_approved')
    expect(await code(emma.putSnapshot(url, 'x'))).toBe('forbidden')
    expect(await code(emma.fetchPage(url))).toBe('not_approved')
    const ask = () =>
      emma.requestJson('/quell/ai/chat/completions', { method: 'POST', json: { messages: [] } })
    expect(await code(ask())).toBe('not_approved')

    // The admin sees addresses, not only ids.
    const admin = await signInAdmin(server)
    expect(await (await admin.query('SELECT email, approved FROM access ORDER BY email')).text()).toContain(
      'emma@example.com',
    )
    expect((await admin.approve('emma@example.com')).ok).toBe(true)

    expect((await emma.getMe()).approved).toBe(true)
    expect(await code(emma.pullLibrary())).toBe('ok')
    expect(await code(emma.putSnapshot(url, 'x'))).toBe('ok')
    expect(await code(finn.pullLibrary())).toBe('not_approved')
  })

  it('does not reach into the network it stands in', async () => {
    const grace = await newUser(server, mail, 'grace@example.com')
    await grace.getMe()
    await (await signInAdmin(server)).approve('grace@example.com')
    for (const url of [
      server.baseUrl,
      'http://localhost/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://silo:9000/',
    ]) {
      const answer = await fetch(`${server.baseUrl}/quell/fetch?url=${encodeURIComponent(url)}`, {
        headers: { Authorization: `Bearer ${await grace.getToken()}` },
      })
      expect([url, answer.status, await answer.text()]).toEqual([url, 403, 'blocked_address'])
    }
  })
})

describe('a closed server', () => {
  let server
  beforeAll(async () => {
    server = await startServer()
  })
  afterAll(() => server?.stop())

  it('is the default, needs no mail server and takes only who the admin adds', async () => {
    expect(await getServerInfo(server.baseUrl)).toEqual({ signup: 'closed', ai: false })
    expect(await code(register(server.baseUrl, 'eve@example.com', PASSWORD))).toBe('forbidden')

    const admin = await signInAdmin(server)
    expect((await admin.createUser('hans@example.com')).ok).toBe(true)
    const hans = await ServerSession.login(server.baseUrl, 'hans@example.com', PASSWORD)
    expect(await hans.getMe()).toEqual({ email: 'hans@example.com', approved: true, ai: false })
    expect(await code(saveToServer(hans, { url: 'https://example.com/', title: 'Example' }))).toBe('ok')
    const ask = hans.requestJson('/quell/ai/chat/completions', { method: 'POST', json: { messages: [] } })
    expect(await code(ask)).toBe('not_found')
  })
})

describe('settings that cannot work', () => {
  it.each([
    [{ SIGNUP: 'opne' }, 'SIGNUP must be'],
    [{ SIGNUP: 'open' }, 'needs a mail server'],
    [{ AI_DAILY_LIMIT: 'many' }, 'AI_DAILY_LIMIT must be'],
  ])('stop the start with a reason: %o', async (env, reason) => {
    await expect(startServer(env)).rejects.toThrow(reason)
  })
})
