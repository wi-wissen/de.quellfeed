// The client for Quell Feed's own server (apps/server). Accounts, passwords and files are
// TrailBase's standard endpoints under /api, everything else is ours under /quell.
//
// Only needs `fetch`, so the app and the background of the browser extension share it.
// Errors are the short codes of syncErrors.js; nothing thrown or logged here carries a
// password or a token.

import { decodePage } from './page.js'

const TIMEOUT_MS = 30000
// Tokens live for an hour. Renewed a little early, so none expires on its way to the server.
const RENEW_BEFORE_MS = 60000

export const DEFAULT_SERVER_SETTINGS = {
  baseUrl: '',
  email: '',
  refreshToken: '',
  approved: false,
  ai: false,
  lastSync: null,
}

/** The address as people type it, as an origin plus path. '' when it cannot be one. */
export function normalizeServerUrl(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw)
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `${isLocal ? 'http' : 'https'}://${raw}`)
    if (url.username || url.password) return ''
    return (url.origin + url.pathname).replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export function isServerConnected(settings) {
  return Boolean(settings?.baseUrl && settings?.refreshToken)
}

function codeForStatus(status) {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rate_limited'
  if (status === 507) return 'library_full'
  if (status >= 500) return 'server_error'
  return 'request_failed'
}

function failure(code, status) {
  const error = new Error(code)
  if (status) error.status = status
  return error
}

async function request(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeout || TIMEOUT_MS)
  let response
  let text
  let bytes
  try {
    response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        ...(options.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
      body: options.json === undefined ? undefined : JSON.stringify(options.json),
      // Tokens go into a header. No cookie is ever wanted, sent or kept.
      credentials: 'omit',
      redirect: options.redirect || 'follow',
      signal: controller.signal,
    })
    if (options.raw && response.ok) bytes = await response.arrayBuffer()
    else text = await response.text()
  } catch {
    throw failure('network_error')
  } finally {
    clearTimeout(timer)
  }

  // A redirect we asked not to follow: browsers hide its status, Node does not.
  const isRedirect = response.type === 'opaqueredirect' || response.status === 303
  if (!response.ok && !(options.redirect === 'manual' && isRedirect)) {
    const code = codeForStatus(response.status)
    // Our own endpoints say which kind of "no" this is.
    throw failure(code === 'forbidden' && text === 'not_approved' ? 'not_approved' : code, response.status)
  }
  return { text, bytes, headers: response.headers }
}

async function requestJson(url, options) {
  const { text } = await request(url, options)
  try {
    return JSON.parse(text)
  } catch {
    throw failure('invalid_payload')
  }
}

// ── Without an account ──────────────────────────────────────────────────────

/**
 * Asks an address whether Quell Feed runs there.
 * @returns {Promise<{signup: 'open'|'approval'|'closed', ai: boolean}>}
 * @throws {Error} not_quell_feed, network_error
 */
export async function getServerInfo(baseUrl) {
  let info
  try {
    info = await requestJson(`${baseUrl}/quell/info`, { timeout: 10000 })
  } catch (err) {
    throw err.message === 'network_error' ? err : failure('not_quell_feed')
  }
  if (info?.name !== 'quell-feed') throw failure('not_quell_feed')
  return { signup: info.signup, ai: Boolean(info.ai) }
}

/** @throws {Error} password_rejected, mail_failed, forbidden (registration is closed), … */
export async function register(baseUrl, email, password) {
  try {
    await request(`${baseUrl}/api/auth/v1/register`, {
      method: 'POST',
      // Answers with a redirect as well, which is meant for pages without scripts.
      redirect: 'manual',
      // Where the link in the e-mail ends up: the web app, which says "confirmed".
      json: { email, password, password_repeat: password, redirect_uri: '/confirmed' },
    })
  } catch (err) {
    if (err.status === 400) throw failure('password_rejected')
    if (err.status === 424) throw failure('mail_failed')
    throw err
  }
}

export async function requestPasswordReset(baseUrl, email) {
  await request(`${baseUrl}/api/auth/v1/reset_password/request`, { method: 'POST', json: { email } })
}

// ── With an account ─────────────────────────────────────────────────────────

function readClaims(token) {
  try {
    const part = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    return JSON.parse(atob(part))
  } catch {
    return {}
  }
}

/**
 * A signed-in connection. Holds the short-lived token in memory and renews it when needed;
 * only the refresh token is worth storing.
 */
export class ServerSession {
  constructor({ baseUrl, refreshToken }) {
    this.baseUrl = baseUrl
    this.refreshToken = refreshToken
    this.authToken = ''
    this.renewing = null
  }

  /** @throws {Error} unauthorized (wrong password, or the address is not confirmed yet), … */
  static async login(baseUrl, email, password) {
    const tokens = await requestJson(`${baseUrl}/api/auth/v1/login`, {
      method: 'POST',
      json: { email, password },
    })
    if (!tokens.refresh_token) throw failure('invalid_payload')
    const session = new ServerSession({ baseUrl, refreshToken: tokens.refresh_token })
    session.authToken = tokens.auth_token
    return session
  }

  async getToken() {
    const expires = (readClaims(this.authToken).exp || 0) * 1000
    if (this.authToken && expires - Date.now() > RENEW_BEFORE_MS) return this.authToken

    // One renewal, however many requests are waiting for it.
    this.renewing ||= requestJson(`${this.baseUrl}/api/auth/v1/refresh`, {
      method: 'POST',
      json: { refresh_token: this.refreshToken },
    })
      .then(tokens => {
        this.authToken = tokens.auth_token
        return this.authToken
      })
      .finally(() => {
        this.renewing = null
      })
    return this.renewing
  }

  async _options(options) {
    const token = await this.getToken()
    return { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } }
  }

  async request(path, options = {}) {
    return request(this.baseUrl + path, await this._options(options))
  }

  async requestJson(path, options = {}) {
    return requestJson(this.baseUrl + path, await this._options(options))
  }

  /** @returns {Promise<{email: string, approved: boolean, ai: boolean}>} */
  getMe() {
    return this.requestJson('/quell/me')
  }

  /** Ends the session on the server. The device forgets its token either way. */
  async logout() {
    try {
      await request(`${this.baseUrl}/api/auth/v1/logout`, {
        method: 'POST',
        json: { refresh_token: this.refreshToken },
      })
    } catch {
      // Offline, or the session was gone already.
    }
  }

  pullLibrary() {
    return this.requestJson('/quell/library')
  }

  /** @throws {Error} conflict when somebody else wrote since `rev` */
  pushLibrary(rev, items) {
    return this.requestJson('/quell/library', { method: 'POST', json: { rev, items } })
  }

  /** Keeps the readable text of a page with the account, for the other devices. */
  async putSnapshot(url, html) {
    await this.getToken()
    await this.request('/api/records/v1/snapshot', {
      method: 'POST',
      json: {
        owner: readClaims(this.authToken).sub,
        url,
        page: {
          name: 'page',
          filename: 'page.html',
          // Plain text on purpose: opened directly, a stored page must not run as the server's.
          content_type: 'text/plain; charset=utf-8',
          data: toBase64Url(html),
        },
      },
    })
  }

  async getSnapshot(id) {
    const { text } = await this.request(`/api/records/v1/snapshot/${encodeURIComponent(id)}/file/page`)
    return text
  }

  /** A foreign page, fetched by the server. For the web app, where CORS forbids it. */
  async fetchPage(url, headers = {}) {
    const { bytes, headers: answer } = await this.request(`/quell/fetch?url=${encodeURIComponent(url)}`, {
      headers,
      raw: true,
    })
    return {
      status: Number(answer.get('x-quell-status')) || 200,
      data: decodePage(bytes, answer.get('x-quell-type') || ''),
    }
  }
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  // In pieces: a page has more bytes than a call can have arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_')
}
