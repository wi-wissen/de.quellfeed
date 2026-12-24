import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/utils/http.js', () => ({ httpGet: vi.fn(async () => ({ status: 500, data: '' })) }))

import { store } from '../src/store/index.js'
import { ServerSession, normalizeServerUrl } from '@quell-feed/core/server.js'
import {
  chunkChanges,
  diffRows,
  removeFromServer,
  saveToServer,
  syncWithServer,
} from '@quell-feed/core/serverSync.js'
import { setServerSession } from '../src/utils/serverSession.js'

/** A server with one library in memory that behaves like apps/server. */
function fakeServer(items = [], { onPull } = {}) {
  const server = {
    rev: 0,
    items: [...items],
    refreshToken: 'token',
    baseUrl: 'https://quell.example.com',
    pushes: 0,
    async pullLibrary() {
      const state = structuredClone({ rev: server.rev, items: server.items, snapshots: [] })
      await onPull?.(server)
      return state
    },
    async pushLibrary(rev, changes) {
      if (rev !== server.rev) throw new Error('conflict')
      server.pushes++
      for (const change of changes) {
        server.items = server.items.filter(item => item.kind !== change.kind || item.url !== change.url)
        if (change.body || change.deleted) server.items.push(JSON.parse(JSON.stringify(change)))
      }
      return { rev: ++server.rev }
    },
    getMe: async () => ({ email: 'a@example.com', approved: true, ai: true }),
    getToken: async () => 'short-lived',
    logout: vi.fn(async () => {}),
    getSnapshot: vi.fn(
      async () => `<html><body><article><p>${'stored '.repeat(40)}</p></article></body></html>`,
    ),
  }
  return server
}

const now = () => new Date().toISOString()
const article = (url, fields = {}) => ({
  id: url,
  feedId: null,
  url,
  title: url,
  isSaved: true,
  isRead: false,
  publishedAt: now(),
  updatedAt: now(),
  ...fields,
})
const urlsOf = server => server.items.filter(item => item.body).map(item => item.url)

describe('the address of a server', () => {
  it.each([
    ['quell.example.com', 'https://quell.example.com'],
    [' https://Quell.example.com/ ', 'https://quell.example.com'],
    ['https://example.com/quell/', 'https://example.com/quell'],
    ['localhost:4000', 'http://localhost:4000'],
    ['http://192.168.1.5:4000', 'http://192.168.1.5:4000'],
    ['https://user:pw@example.com', ''],
    ['', ''],
    ['no address', ''],
  ])('%s', (input, expected) => {
    expect(normalizeServerUrl(input)).toBe(expected)
  })
})

describe('sync row by row', () => {
  it('writes only what differs', async () => {
    const server = fakeServer()
    const local = {
      feeds: [],
      articles: [article('https://a.example/1'), article('https://a.example/2')],
      tombstones: {},
    }
    await syncWithServer(local, server)
    expect(server.pushes).toBe(1)
    await syncWithServer(local, server)
    expect(server.pushes).toBe(1)
  })

  it('starts over when another device was faster', async () => {
    let raced = false
    const server = fakeServer([], {
      async onPull(state) {
        if (raced) return
        raced = true
        await state.pushLibrary(state.rev, [
          {
            kind: 'article',
            url: 'https://a.example/other',
            body: { isSaved: true, title: 'x', updatedAt: now() },
          },
        ])
      },
    })
    const result = await syncWithServer({ articles: [article('https://a.example/mine')] }, server)
    expect(urlsOf(server).sort()).toEqual(['https://a.example/mine', 'https://a.example/other'])
    expect(result.articles).toHaveLength(2)
  })

  it('keeps fields it does not know', () => {
    const old = { kind: 'article', url: 'u', body: { title: 'a', fromTheFuture: 1 } }
    expect(diffRows([old], [{ kind: 'article', url: 'u', body: { title: 'a' } }])).toEqual([])
    expect(diffRows([old], [{ kind: 'article', url: 'u', body: { title: 'b' } }])[0].body.fromTheFuture).toBe(
      1,
    )
  })

  it('splits what is too much for one request', () => {
    const changes = Array.from({ length: 1000 }, (_, i) => ({ kind: 'article', url: `${i}` }))
    expect(chunkChanges(changes).map(chunk => chunk.length)).toEqual([400, 400, 200])
    const heavy = Array.from({ length: 3 }, () => ({ url: 'x'.repeat(400_000) }))
    expect(chunkChanges(heavy)).toHaveLength(3)
  })

  it('saves an article that came through a feed without tearing it out of the feed', async () => {
    const url = 'https://a.example/story'
    const feedUrl = 'https://a.example/feed'
    const server = fakeServer([
      { kind: 'feed', url: feedUrl, body: { title: 'A', updatedAt: '2026-01-01T00:00:00.000Z' } },
      {
        kind: 'article',
        url,
        body: {
          feedUrl,
          title: 'Story',
          isSaved: false,
          summary: 'short',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ])
    await saveToServer(server, { url, title: 'Story' })
    const saved = () => server.items.find(item => item.url === url)
    expect(saved().body).toMatchObject({ isSaved: true, feedUrl, summary: 'short' })

    // Taken off the list it goes back to being an article of its feed.
    await new Promise(resolve => setTimeout(resolve, 2))
    await removeFromServer(server, url)
    expect(saved().body).toMatchObject({ isSaved: false, feedUrl })
  })

  it('saves a page again that was removed before', async () => {
    const url = 'https://a.example/again'
    const server = fakeServer([{ kind: 'article', url, deleted: '2026-01-01T00:00:00.000Z' }])
    await saveToServer(server, { url, title: 'Again' })
    expect(urlsOf(server)).toEqual([url])
  })
})

describe('the store and its server', () => {
  let server

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server = fakeServer()
    vi.spyOn(ServerSession, 'login').mockResolvedValue(server)
    store.feeds = []
    store.articles = []
    store.tombstones = { feeds: {}, articles: {} }
  })
  afterEach(async () => {
    setServerSession(server)
    await store.disconnectServer()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const connect = async () => {
    await store.connectServer(server.baseUrl, 'a@example.com', 'password')
    setServerSession(server)
  }

  it('hands changes over by itself, many at once as one', async () => {
    await connect()
    store.articles = [article('https://a.example/1'), article('https://a.example/2')]
    await store.markRead('https://a.example/1')
    await store.markRead('https://a.example/2')
    expect(server.pushes).toBe(0)
    await vi.advanceTimersByTimeAsync(2500)
    expect(server.pushes).toBe(1)
    expect(server.items.every(item => item.body.isRead)).toBe(true)
  })

  it('does not undo what its user does during a sync', async () => {
    await connect()
    store.articles = [article('https://a.example/1', { updatedAt: '2026-01-01T00:00:00.000Z' })]
    const push = server.pushLibrary
    server.pushLibrary = async (...args) => {
      await store.markRead('https://a.example/1')
      return push(...args)
    }
    await store.syncWithServer()
    expect(store.articles[0].isRead).toBe(true)
  })

  it('uses the AI of the server with the login, and gives it back when signing out', async () => {
    await store.setAiSettings({ provider: 'openrouter', apiKey: 'my-own' })
    await connect()
    await store.setAiSettings({ provider: 'server', model: 'server' })
    expect(store.aiReady).toBe(true)
    expect(store.aiSettings.baseUrl).toBe('https://quell.example.com/quell/ai')
    await store.disconnectServer()
    expect(store.settings.ai).toMatchObject({ provider: 'openrouter', apiKey: 'my-own' })
    await store.setAiSettings({ apiKey: '' })
  })

  it('reads an article from the stored page when there is one', async () => {
    await connect()
    store.serverSnapshots = new Map([['https://a.example/1', 'id']])
    const { html } = await store.fetchArticle(article('https://a.example/1', { title: '', description: '' }))
    expect(html).toContain('stored')
  })

  it('keeps the login out of the plain settings', async () => {
    await connect()
    expect(store.settings.server.refreshToken).toBe('token')
    expect(JSON.stringify(Object.values(localStorage))).not.toMatch(/"refreshToken\\*":\\*"token/)
  })
})
