import { readPageMetadata } from '@quell-feed/core/page.js'
import { httpGet } from './http.js'

/**
 * Reads the metadata of a single web page so it can be stored as a standalone
 * article — the manual counterpart to an article arriving through a feed.
 */
export async function fetchLinkMetadata(inputUrl) {
  const url = normalizeUrl(inputUrl)
  const res = await httpGet(url)
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`)

  return readPageMetadata(new DOMParser().parseFromString(res.data, 'text/html'), url)
}

export function normalizeUrl(inputUrl) {
  const raw = String(inputUrl || '').trim()
  if (!raw) throw new Error('empty_url')

  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  const url = new URL(withProtocol) // throws on garbage input, which the caller reports as invalid_url
  return url.href
}
