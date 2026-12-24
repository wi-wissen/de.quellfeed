// A web page as bytes or as a document: its text encoding and what it says about itself.
// Shared by the app and by the script the browser extension runs in the page.

/**
 * Decodes a fetched page or feed. `response.text()` always assumes UTF-8, but plenty of old
 * feeds are Latin-1 and say so in the header, in the XML declaration or in a meta tag.
 */
export function decodePage(bytes, contentType = '') {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048))
  const label =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ||
    /^\s*<\?xml[^>]*encoding=["']([\w-]+)/i.exec(head)?.[1] ||
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ||
    'utf-8'
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

/** What an article is stored with, read from the page's head. */
export function readPageMetadata(doc, url) {
  const canonical = canonicalUrl(doc, url)
  return {
    url: canonical,
    title:
      meta(doc, 'og:title') || meta(doc, 'twitter:title') || textOf(doc, 'title') || hostnameOf(canonical),
    description: (
      meta(doc, 'og:description') ||
      meta(doc, 'twitter:description') ||
      meta(doc, 'description') ||
      ''
    ).slice(0, 280),
    image: absoluteUrl(meta(doc, 'og:image') || meta(doc, 'twitter:image'), canonical),
    publishedAt: parseDate(meta(doc, 'article:published_time') || meta(doc, 'og:article:published_time')),
    source: meta(doc, 'og:site_name') || hostnameOf(canonical),
  }
}

/**
 * The address the page gives itself, without tracking parameters and the like. Only within
 * its own site: otherwise a page could be stored under somebody else's address.
 */
function canonicalUrl(doc, url) {
  const claimed = absoluteUrl(meta(doc, 'og:url') || linkHref(doc, 'canonical'), url)
  if (!claimed) return url
  const [a, b] = [hostnameOf(claimed), hostnameOf(url)]
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`) ? claimed : url
}

function meta(doc, name) {
  const el = doc.querySelector(`meta[property="${name}"]`) || doc.querySelector(`meta[name="${name}"]`)
  return (el?.getAttribute('content') || '').trim()
}

function linkHref(doc, rel) {
  return (doc.querySelector(`link[rel="${rel}"]`)?.getAttribute('href') || '').trim()
}

function textOf(doc, selector) {
  return (doc.querySelector(selector)?.textContent || '').trim()
}

function absoluteUrl(value, baseUrl) {
  if (!value) return null
  try {
    const url = new URL(value, baseUrl)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function parseDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
