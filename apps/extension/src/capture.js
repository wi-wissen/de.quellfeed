// Runs in the page, only when its user clicks the icon, and hands back what is on it. The app
// takes the readable part out later, with the same code as for every other article.

import { readPageMetadata } from '@quell-feed/core/page.js'

const MAX_CHARS = 3_000_000
// Nothing of this is ever article text, and form fields are nobody's business.
const USELESS = 'script, style, template, svg, iframe, object, embed, input, textarea, select, button'

globalThis.quellFeedCapture = () => {
  const page = readPageMetadata(document, location.href.split('#')[0])
  const root = document.documentElement.cloneNode(true)
  root.querySelectorAll(USELESS).forEach(element => element.remove())
  const html = `<!doctype html>${root.outerHTML}`
  return html.length > MAX_CHARS ? page : { ...page, html }
}
