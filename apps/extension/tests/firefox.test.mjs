import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { freePort, until } from '../../server/tests/harness.mjs'
import { startNewspaper } from './site.mjs'

// Firefox, untouched build, real click on the icon in the address bar. Driven by geckodriver
// (GECKODRIVER_URL names a running one), because only that reaches the browser's own buttons.

let driver
let base
let session
let site
let profile

async function call(method, command, body) {
  const response = await fetch(`${base}/session${session ? `/${session}` : ''}${command}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
  })
  const { value } = await response.json()
  if (value?.error) throw new Error(`${command}: ${value.message}`)
  return value
}

const goTo = url => call('POST', '/url', { url })
const run = (script, ...args) => call('POST', '/execute/sync', { script, args })

/** Runs a script in Firefox's own window instead of the page. */
async function inBrowser(script, ...args) {
  await call('POST', '/moz/context', { context: 'chrome' })
  try {
    return await run(script, ...args)
  } finally {
    await call('POST', '/moz/context', { context: 'content' })
  }
}

const STAR = 'const button = document.getElementById("pageAction-urlbar-quell-feed_quellfeed_de");'
const lookAtStar = () =>
  inBrowser(`${STAR} if (!button) return null
    const { width } = button.getBoundingClientRect()
    return { visible: width > 0, label: button.getAttribute('tooltiptext'), image: button.getAttribute('style') }`)
const clickStar = () => inBrowser(`${STAR} button.click()`)

beforeAll(async () => {
  site = await startNewspaper()
  base = process.env.GECKODRIVER_URL
  if (!base) {
    const port = await freePort()
    base = `http://127.0.0.1:${port}`
    driver = spawn('geckodriver', ['--port', port, '--allow-system-access'], { stdio: 'ignore' })
  }
  await until(
    () =>
      fetch(`${base}/status`).then(
        r => r.ok,
        () => false,
      ),
    'geckodriver',
  )
  const { sessionId } = await call('POST', '', {
    capabilities: {
      alwaysMatch: {
        'moz:firefoxOptions': { args: ['-headless'], prefs: { 'intl.accept_languages': 'en-US' } },
      },
    },
  })
  session = sessionId

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'quell-firefox-'))
  const xpi = path.join(profile, 'quell-feed.xpi')
  execFileSync('zip', ['-qr', xpi, '.'], { cwd: path.join(import.meta.dirname, '../dist/firefox') })
  const addon = fs.readFileSync(xpi).toString('base64')
  expect(await call('POST', '/moz/addon/install', { addon, temporary: true })).toBe('quell-feed@quellfeed.de')
})
afterAll(async () => {
  await call('DELETE', '').catch(() => {})
  driver?.kill()
  site?.stop()
  if (profile) fs.rmSync(profile, { recursive: true, force: true })
})

it('saves with the icon in the address bar and shows the page in the app', async () => {
  await goTo(`${site.url}/login`)
  await goTo(`${site.url}/story/harbour`)
  const outlined = await until(async () => {
    const star = await lookAtStar()
    return star?.visible && star
  }, 'the icon in the address bar')
  expect(outlined.label).toBe('Save to Quell Feed')
  expect(outlined.image).toContain('/unsaved.svg')

  await clickStar()
  const filled = await until(async () => {
    const star = await lookAtStar()
    return star?.label === 'Remove from Quell Feed' && star
  }, 'the filled icon')
  expect(filled.image).toContain('/saved.svg')

  // The button in the toolbar opens the app.
  const before = await call('GET', '/window/handles')
  await inBrowser(`
    const id = 'quell-feed_quellfeed_de-browser-action'
    const node = document.getElementById(id) || gUnifiedExtensions.panel?.querySelector('#' + id)
    const { WebExtensionPolicy } = window
    const extension = WebExtensionPolicy.getByID('quell-feed@quellfeed.de').extension
    extension.apiManager.global.browserActionFor(extension).triggerAction(window)`)
  const app = await until(
    async () => (await call('GET', '/window/handles')).find(handle => !before.includes(handle)),
    'the tab with the app',
  )
  await call('POST', '/window', { handle: app })
  await until(
    () => run('return document.body?.innerText.includes("Story harbour")'),
    'the article on the list',
  )
  await run('document.querySelector(".article-card a, .article-card").click()')
  const text = await until(
    () =>
      run(
        'return document.querySelector("iframe")?.contentDocument?.body?.innerText || document.querySelector("iframe")?.srcdoc',
      ),
    'the article',
  )
  expect(text).toContain('Only for subscribers')

  // The same click takes it off the list again.
  await call('POST', '/window', { handle: before[0] })
  const labelled = label => async () => (await lookAtStar())?.label === label
  // Firefox draws the icon anew after a change of tabs.
  await until(labelled('Remove from Quell Feed'), 'the filled icon again')
  await clickStar()
  await until(labelled('Save to Quell Feed'), 'the outlined icon')
})
