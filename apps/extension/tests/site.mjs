import { startSite } from '../../server/tests/harness.mjs'

const paragraph = 'The harbour was quiet that morning, and the boats lay still on the grey water. '.repeat(6)

/** A newspaper that shows the whole article only to readers with its cookie. */
export function startNewspaper() {
  return startSite((req, res) => {
    const { pathname, origin } = new URL(req.url, `http://${req.headers.host}`)
    if (pathname === '/login') {
      return res
        .writeHead(200, { 'set-cookie': 'subscriber=yes; Path=/', 'content-type': 'text/html' })
        .end('Welcome')
    }
    if (pathname === '/feed') {
      const item = n =>
        `<item><title>Feed story ${n}</title><link>${origin}/feed-story/${n}</link><description>About ${n}</description><pubDate>${new Date().toUTCString()}</pubDate></item>`
      res.writeHead(200, { 'content-type': 'application/rss+xml' })
      return res.end(
        `<?xml version="1.0"?><rss version="2.0"><channel><title>Harbour News</title>${item(1)}${item(2)}</channel></rss>`,
      )
    }
    const isSubscriber = (req.headers.cookie || '').includes('subscriber=yes')
    const name = pathname.split('/').pop()
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><html lang="en"><head><title>Story ${name}</title>
      <meta property="og:url" content="${origin}${pathname}"><meta property="og:description" content="What happened">
      <script>window.tracker = 'tracker-code'</script></head>
      <body><nav>Menu</nav><article><h1>Story ${name}</h1><p>${paragraph}</p>
      <p>${isSubscriber ? `Only for subscribers: ${paragraph}` : 'Please subscribe to read on.'}</p><p>${paragraph}</p></article>
      <input value="typed secret"></body></html>`)
  })
}
