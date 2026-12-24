import { debug } from '@quell-feed/core/log.js'
import { buildSyncPayload, mergeSyncState, serializeSyncPayload } from '@quell-feed/core/syncState.js'
import { getFile, putFile, testConnection, isWebdavConfigured } from './webdav.js'

// WebDAV sync: one file, fetched, merged and written back. What is in the file and how two
// states become one is packages/core/src/syncState.js; the HTTP side is webdav.js.

/**
 * The settings blob the store persists under `settings.webdav`.
 * `path` is the sync file relative to `baseUrl` (it may be nested: `Apps/Quell/x.json`).
 * The folder it lives in must already exist — we cannot MKCOL it (see webdav.js).
 */
export const DEFAULT_WEBDAV_SETTINGS = {
  baseUrl: '',
  username: '',
  password: '',
  path: 'quellfeed-sync.json',
  enabled: false,
  lastSync: null,
}

// ── The round-trip ──────────────────────────────────────────────────────────

// Re-exported so the store has a single import for everything sync-related.
export { isWebdavConfigured }

/**
 * Checks server, credentials and path. A 404 on the sync file is not an error — on the
 * first ever sync the file simply is not there yet.
 *
 * @param {object} settings `settings.webdav`
 * @returns {Promise<{ok: true, status: number, exists: boolean}>}
 * @throws {Error} not_configured, dev_unsupported, unauthorized, forbidden, server_error,
 *   network_error, request_failed
 */
export function testWebdavConnection(settings) {
  return testConnection(settings)
}

/**
 * The whole round-trip: GET (with the ETag) → parse → merge → PUT (with If-Match).
 *
 * On 412 (another device wrote between our GET and our PUT) it fetches once more, merges
 * again and retries — which is safe precisely because mergeSyncState() is pure and
 * idempotent: merging the same state twice yields the same state. A second 412 gives up
 * with `conflict`; at that point the user is better served by being told than by an app
 * that hammers the server.
 *
 * Nothing is written when the merge produced no remote change — a device that only reads
 * costs one GET per sync.
 *
 * @param {{feeds?: Array, articles?: Array, tombstones?: object}} localState from the store
 * @param {object} settings `settings.webdav`
 * @param {{now?: Date|string|number, newId?: () => string}} [options]
 * @returns {Promise<{feeds: Array, articles: Array, tombstones: object, changed: boolean,
 *   pushed: number, pulled: number, etag: string|null}>}
 *   The caller assigns feeds/articles/tombstones back into the store and saves them.
 * @throws {Error} not_configured, dev_unsupported, unauthorized, forbidden, not_found
 *   (the folder does not exist), conflict, invalid_payload, server_error, network_error,
 *   request_failed
 */
export async function syncWithWebdav(localState, settings, options = {}) {
  if (!isWebdavConfigured(settings)) throw new Error('not_configured')

  const attempt = async () => {
    const remoteFile = await getFile(settings)
    const remote = remoteFile.status === 404 || !remoteFile.data ? null : remoteFile.data

    const merged = mergeSyncState(localState, remote, options)

    if (!merged.remoteChanged) {
      return { merged, etag: remoteFile.etag, pushed: 0 }
    }

    const body = serializeSyncPayload(buildSyncPayload(merged, { now: options.now }))
    const put = await putFile(settings, '', body, {
      etag: remoteFile.etag,
      // First write ever: refuse to overwrite a file that appeared in the meantime. The
      // 412 then routes into the same retry as any other conflict.
      ifNoneMatch: remoteFile.etag ? null : '*',
    })

    return { merged, etag: put.etag, pushed: merged.pushed }
  }

  let result
  try {
    result = await attempt()
  } catch (err) {
    if (err?.message !== 'conflict') throw err
    // Someone else wrote first. Everything we know still holds — merge it with what is
    // there now and write once more.
    debug('[sync] write conflict, merging again')
    result = await attempt()
  }

  return {
    feeds: result.merged.feeds,
    articles: result.merged.articles,
    tombstones: result.merged.tombstones,
    changed: result.merged.changed,
    pulled: result.merged.pulled,
    pushed: result.pushed,
    etag: result.etag ?? null,
  }
}
