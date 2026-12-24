import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { chromium } from 'playwright'
import { removeFromServer, saveToServer } from '@quell-feed/core/serverSync.js'
import { newUser, startMail, startServer, until, PASSWORD } from '../../server/tests/harness.mjs'
import { startNewspaper } from './site.mjs'

let mail
let server
let site
let context
let worker

/**
 * The extension as built, with one difference: a test cannot press the real button, so the
 * permission that comes with a click (activeTab) is given in advance.
 */
function prepareExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quell-extension-'))
  fs.cpSync(path.join(import.meta.dirname, '../dist/chrome'), dir, { recursive: true })
  const file = path.join(dir, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...manifest, host_permissions: ['*://*/*'] }))
  return dir
}

const click = page =>
  worker.evaluate(async url => {
    const tab = (await chrome.tabs.query({})).find(candidate => candidate.url === url)
    chrome.action.onClicked.dispatch(tab)
  }, page.url())

const titleOf = page =>
  worker.evaluate(async url => {
    const tab = (await chrome.tabs.query({})).find(candidate => candidate.url === url)
    return chrome.action.getTitle({ tabId: tab.id })
  }, page.url())

const isFilled = async page => (await titleOf(page)) === 'Remove from Quell Feed'
const stored = key => worker.evaluate(name => chrome.storage.local.get(name), key)

async function visit(pathname) {
  const page = await context.newPage()
  await page.goto(site.url + pathname)
  return page
}

async function openApp() {
  const page = await context.newPage()
  page.on('pageerror', err => problems.push(err.message))
  page.on('console', message => {
    if (/Content Security Policy|unsafe-eval/.test(message.text())) problems.push(message.text())
  })
  await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`)
  return page
}

const problems = []

beforeAll(async () => {
  ;[mail, site] = await Promise.all([startMail(), startNewspaper()])
  server = await startServer({ SIGNUP: 'open', SMTP_HOST: '127.0.0.1', SMTP_PORT: mail.port })
})
afterAll(async () => {
  await server?.stop()
  mail?.stop()
  site?.stop()
})

beforeEach(async () => {
  const extension = prepareExtension()
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'en-US',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--lang=en-US'],
  })
  context.setDefaultTimeout(10000)
  worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
})
afterEach(() => context?.close())

describe('without a server', () => {
  it('saves what its user sees, shows it, and takes it off the list again', async () => {
    await (await visit('/login')).close()
    const page = await visit('/story/harbour?utm_source=mail#top')
    await until(async () => (await titleOf(page)) === 'Save to Quell Feed', 'the outlined icon')

    await click(page)
    await until(() => isFilled(page), 'the filled icon')
    const inbox = Object.entries(await stored(null)).find(([key]) => key.startsWith('inbox:'))[1]
    expect(inbox.page.url).toBe(`${site.url}/story/harbour`)
    expect(inbox.page.html).not.toMatch(/tracker-code|typed secret/)

    const app = await openApp()
    await app.getByText('Story harbour').first().click()
    const article = app.frameLocator('iframe')
    await article.getByText('Only for subscribers').first().waitFor()

    // The app knows it now, and the inbox is empty.
    await until(
      async () => !Object.keys(await stored(null)).some(key => key.startsWith('inbox:')),
      'an empty inbox',
    )

    await click(page)
    await until(async () => !(await isFilled(page)), 'the outlined icon')
    await until(async () => (await stored('saved')).saved.length === 0, 'an empty list')
    expect(problems).toEqual([])
  })

  it('reads feeds in the tab', async () => {
    const app = await openApp()
    await app.locator('.tab-link', { hasText: 'Feed' }).first().click()
    await app.locator('#view-feed .fab a').click()
    await app.locator('[data-name=add-feed] input').fill(`${site.url}/feed`)
    await app.locator('[data-name=add-feed] input').press('Enter')
    await app.getByText('Feed story 1').first().waitFor()
  })
})

describe('with a server', () => {
  async function signIn(app, email) {
    await app.locator('.tab-link', { hasText: 'Settings' }).click()
    await app.locator('#view-settings').locator('a[href="/settings/sync/"]').click()
    await app.locator('#view-settings').locator('a[href="/settings/sync/server/"]').click()
    await app.locator('.server-form input[type=url]').fill(server.baseUrl)
    await app.locator('.server-form input[type=email]').fill(email)
    await app.locator('.server-form input[type=password]').fill(PASSWORD)
    await app.locator('[data-name=settings-server]').getByText('Sign in', { exact: true }).click()
    await app.getByText('Changes go to the server by themselves.').waitFor()
  }

  it('sends pages there without the app being open, and hears of the phone', async () => {
    const phone = await newUser(server, mail, 'ida@example.com')
    const app = await openApp()
    await signIn(app, 'ida@example.com')
    await until(async () => (await stored('server')).server?.refreshToken, 'the login for the background')
    await app.close()

    await (await visit('/login')).close()
    const page = await visit('/story/quay')
    await click(page)
    const url = `${site.url}/story/quay`
    const library = await until(async () => {
      const state = await phone.pullLibrary()
      return state.items.some(item => item.url === url && item.body?.isSaved) && state
    }, 'the article on the server')
    const [, id] = library.snapshots.find(([address]) => address === url)
    expect(await phone.getSnapshot(id)).toContain('Only for subscribers')

    // Saved on the phone: filled here after the next look at the server.
    await saveToServer(phone, { url: `${site.url}/story/pier`, title: 'Pier' })
    await removeFromServer(phone, url)
    await worker.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: 'check' }))
    const pier = await visit('/story/pier')
    await until(() => isFilled(pier), 'the filled icon')
    await until(async () => !(await isFilled(page)), 'the outlined icon')

    // Removed here: gone on the phone.
    await click(pier)
    await until(
      async () => (await phone.pullLibrary()).items.find(item => item.url === pier.url())?.deleted,
      'the grave',
    )
  })

  it('keeps pages until the server is back', async () => {
    await newUser(server, mail, 'jon@example.com')
    const app = await openApp()
    await signIn(app, 'jon@example.com')
    await until(async () => (await stored('server')).server, 'the login for the background')
    const { server: login } = await stored('server')
    await app.close()

    await worker.evaluate(state => chrome.storage.local.set({ server: state }), {
      ...login,
      baseUrl: 'http://127.0.0.1:9',
    })
    const page = await visit('/story/dock')
    await click(page)
    await until(() => isFilled(page), 'the filled icon')
    const waiting = async () => Object.keys(await stored(null)).filter(key => key.startsWith('inbox:')).length
    expect(await waiting()).toBe(1)

    await worker.evaluate(state => chrome.storage.local.set({ server: state }), login)
    await worker.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: 'check' }))
    await until(async () => (await waiting()) === 0, 'an empty inbox')
    expect(await isFilled(page)).toBe(true)
  })
})
