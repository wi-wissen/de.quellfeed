// Sync with Quell Feed's own server: the merge of syncState.js, moved row by row instead of
// as one file. A round trip reads the whole library, merges, and writes only what differs.
//
// Every write names the revision it is based on. If another device was faster, the server
// turns it down and we start over with the new state, which is safe because merging the same
// thing twice changes nothing.

import { buildSyncPayload, canonical, mergeSyncState, SYNC_VERSION } from './syncState.js'

const MAX_ATTEMPTS = 4
// Below the server's limits (apps/server/guest/src/library.rs).
const MAX_ITEMS = 400
const MAX_CHARS = 700_000

const keyOf = row => `${row.kind} ${row.url}`

/** The server's rows as the payload that mergeSyncState() understands. */
export function payloadFromRows(rows) {
  const payload = {
    version: SYNC_VERSION,
    feeds: [],
    articles: [],
    tombstones: { feeds: {}, articles: {} },
  }
  for (const row of rows) {
    const list = `${row.kind}s`
    if (list !== 'feeds' && list !== 'articles') continue
    if (row.deleted) payload.tombstones[list][row.url] = row.deleted
    else if (row.body) payload[list].push({ ...row.body, url: row.url })
  }
  return payload
}

function rowsFromPayload(payload) {
  const rows = []
  for (const kind of ['feed', 'article']) {
    for (const { url, ...body } of payload[`${kind}s`]) rows.push({ kind, url, body })
    for (const [url, deleted] of Object.entries(payload.tombstones[`${kind}s`])) {
      rows.push({ kind, url, deleted })
    }
  }
  return rows
}

/** What has to be written so that the server's rows become `wanted`. */
export function diffRows(current, wanted) {
  const before = new Map(current.map(row => [keyOf(row), row]))
  const changes = []

  for (const row of wanted) {
    const old = before.get(keyOf(row))
    before.delete(keyOf(row))
    // Fields a newer version of the app has written stay, even if this one cannot read them.
    const next = row.body ? { ...row, body: { ...old?.body, ...row.body } } : row
    const same =
      old && (old.deleted || null) === (next.deleted || null) && canonical(old.body) === canonical(next.body)
    if (!same) changes.push(next)
  }
  // Left over: expired graves and old unsaved articles. They go without a trace.
  for (const { kind, url } of before.values()) changes.push({ kind, url })
  return changes
}

/** Splits changes into requests the server accepts. */
export function chunkChanges(changes) {
  const chunks = []
  let chunk = []
  let size = 0
  for (const change of changes) {
    const chars = JSON.stringify(change).length
    if (chunk.length > 0 && (chunk.length >= MAX_ITEMS || size + chars > MAX_CHARS)) {
      chunks.push(chunk)
      chunk = []
      size = 0
    }
    chunk.push(change)
    size += chars
  }
  if (chunk.length > 0) chunks.push(chunk)
  return chunks
}

/**
 * One round trip.
 *
 * @param {object|((remote: object) => object)} local the store's state (feeds, articles,
 *   tombstones), or a function that makes it from what the server has
 * @param {import('./server.js').ServerSession} session
 * @param {object} [options] passed on to mergeSyncState()
 * @returns {Promise<{feeds: Array, articles: Array, tombstones: object, changed: boolean,
 *   pulled: number, pushed: number, snapshots: Map<string, string>}>}
 * @throws {Error} unauthorized, not_approved, conflict, network_error, …
 */
export async function syncWithServer(local, session, options = {}) {
  for (let attempt = 1; ; attempt++) {
    const library = await session.pullLibrary()
    const remote = payloadFromRows(library.items)
    const merged = mergeSyncState(typeof local === 'function' ? local(remote) : local, remote, options)
    const changes = diffRows(library.items, rowsFromPayload(buildSyncPayload(merged, options)))

    try {
      let { rev } = library
      for (const chunk of chunkChanges(changes)) ({ rev } = await session.pushLibrary(rev, chunk))
    } catch (err) {
      if (err.message !== 'conflict' || attempt >= MAX_ATTEMPTS) throw err
      // A short, uneven pause, so that two devices do not keep running into each other.
      await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 200 * attempt))
      continue
    }

    return {
      feeds: merged.feeds,
      articles: merged.articles,
      tombstones: merged.tombstones,
      changed: merged.changed,
      pulled: merged.pulled,
      pushed: changes.length > 0 ? merged.pushed : 0,
      snapshots: new Map(library.snapshots || []),
    }
  }
}

/** Saves one page to the account, without a local library. For the browser extension. */
export function saveToServer(session, article) {
  const now = new Date().toISOString()
  return syncWithServer(
    {
      feeds: [],
      articles: [{ publishedAt: now, isRead: false, ...article, isSaved: true, updatedAt: now }],
      tombstones: {},
    },
    session,
  )
}

/**
 * Takes one page off the list. An article from a feed stays in its feed, a saved link goes:
 * the same rule as toggleSave() in the app.
 */
export function removeFromServer(session, url) {
  const now = new Date().toISOString()
  return syncWithServer(remote => {
    const known = remote.articles.find(article => article.url === url)
    if (!known) return {}
    if (known.feedUrl) {
      return { articles: [{ ...known, isSaved: false, isArchived: false, updatedAt: now }] }
    }
    return { tombstones: { feeds: {}, articles: { [url]: now } } }
  }, session)
}
