// The part of the extension without a window. It draws the icon, saves and removes pages, and
// opens the app in a tab. The app itself is the same as on the phone; how the two talk is
// described in apps/mobile/src/utils/extensionBridge.js.
//
// It has to work in three situations: alone (pages wait in the inbox until the app is
// opened), with the app open (it takes them at once), and signed in to a server (pages go
// there directly, so the phone has them even if the app is never opened here).
//
// Browsers stop this script whenever it is idle. Nothing may live in variables only.

import { ServerSession } from '@quell-feed/core/server.js'
import { removeFromServer, saveToServer, syncWithServer } from '@quell-feed/core/serverSync.js'

const { action, alarms, contextMenus, i18n, pageAction, runtime, scripting, storage, tabs } = chrome

const INBOX = 'inbox:'
const CHECK_EVERY_MINUTES = 30

const isPage = url => /^https?:/.test(url || '')
const addressOf = url => url.split('#')[0]

// ── The icon ────────────────────────────────────────────────────────────────

/** The address under which this page is on the list, or null. */
async function findSaved(url) {
  const { saved = [], aliases = {} } = await storage.local.get(['saved', 'aliases'])
  const address = addressOf(url)
  return [address, aliases[address]].find(candidate => saved.includes(candidate)) || null
}

async function draw(tab) {
  if (!isPage(tab.url)) return
  const isSaved = Boolean(await findSaved(tab.url))
  const name = isSaved ? 'saved' : 'unsaved'
  const title = { tabId: tab.id, title: i18n.getMessage(isSaved ? 'remove' : 'save') }
  // Firefox has a place for this in the address bar, next to the star. Chrome has not, there
  // it is the extension's button.
  const button = pageAction || action
  const path = pageAction
    ? `/icons/${name}.svg`
    : { 16: `/icons/${name}-16.png`, 32: `/icons/${name}-32.png`, 64: `/icons/${name}-64.png` }
  // The tab may be gone by now.
  await Promise.all([button.setIcon({ tabId: tab.id, path }), button.setTitle(title)]).catch(() => {})
}

async function drawAll() {
  await Promise.all((await tabs.query({})).map(draw))
}

// ── Saving and removing ─────────────────────────────────────────────────────

let queue = Promise.resolve()
/** One after the other: two quick clicks must not work on the same list at once. */
function run(step) {
  queue = queue.then(step).catch(err => console.warn('[quell]', err.message))
  return queue
}

async function setSaved(url, isSaved) {
  const { saved = [] } = await storage.local.get('saved')
  const others = saved.filter(address => address !== url)
  await storage.local.set({ saved: isSaved ? [...others, url] : others })
}

async function capture(tab) {
  try {
    const target = { tabId: tab.id }
    await scripting.executeScript({ target, files: ['/capture.js'] })
    const [{ result }] = await scripting.executeScript({ target, func: () => globalThis.quellFeedCapture() })
    if (result) return result
  } catch (err) {
    // Some pages are closed to every extension, a PDF for example. The address will do.
    console.warn('[quell] page not readable:', err.message)
  }
  const url = addressOf(tab.url)
  return { url, title: tab.title || url, source: new URL(url).hostname.replace(/^www\./, '') }
}

async function toggle(tab) {
  const known = await findSaved(tab.url)
  const entry = known ? { url: known, removed: true } : { page: await capture(tab) }

  if (entry.page) {
    const address = addressOf(tab.url)
    if (entry.page.url !== address) {
      const { aliases = {} } = await storage.local.get('aliases')
      await storage.local.set({ aliases: { ...aliases, [address]: entry.page.url } })
    }
  }
  const key = `${INBOX}${Date.now()}`
  await storage.local.set({ [key]: entry })
  await setSaved(known || entry.page.url, !known)
  await deliver()
}

/** Takes what is in the inbox to the server, if there is one. */
async function deliver() {
  const { server } = await storage.local.get('server')
  if (!server) return
  const session = new ServerSession(server)
  const entries = Object.entries(await storage.local.get(null))
    .filter(([key]) => key.startsWith(INBOX))
    .sort()

  for (const [key, entry] of entries) {
    if (entry.removed) await removeFromServer(session, entry.url)
    else {
      const { html, ...article } = entry.page
      // The text first: as soon as the article is there, another device may ask for it.
      if (html) await session.putSnapshot(article.url, html)
      await saveToServer(session, article)
    }
    await storage.local.remove(key)
  }
  if (entries.length > 0) await storage.local.set({ serverChanged: Date.now() })
}

/** What was saved on the phone is to be a filled icon here, too. */
async function checkServer() {
  const { server } = await storage.local.get('server')
  if (!server) return
  await deliver()
  const { articles } = await syncWithServer({}, new ServerSession(server))
  await storage.local.set({ saved: articles.filter(article => article.isSaved).map(article => article.url) })
}

// ── The app ─────────────────────────────────────────────────────────────────

async function openApp() {
  const url = runtime.getURL('/index.html')
  const [open] = (await tabs.query({})).filter(tab => tab.url?.startsWith(url))
  if (open) await tabs.update(open.id, { active: true })
  else await tabs.create({ url })
}

// ── Events ──────────────────────────────────────────────────────────────────

if (pageAction) {
  pageAction.onClicked.addListener(tab => run(() => toggle(tab)))
  action.onClicked.addListener(openApp)
} else {
  action.onClicked.addListener(tab => (isPage(tab.url) ? run(() => toggle(tab)) : openApp()))
}

runtime.onInstalled.addListener(() => {
  contextMenus.create({ id: 'open', title: i18n.getMessage('open'), contexts: ['action'] }, () => {
    // Exists already after an update.
    void runtime.lastError
  })
  alarms.create('check', { periodInMinutes: CHECK_EVERY_MINUTES })
  drawAll()
})
contextMenus.onClicked.addListener(openApp)
runtime.onStartup.addListener(() => run(checkServer))
alarms.onAlarm.addListener(() => run(checkServer))

tabs.onUpdated.addListener((_, change, tab) => {
  if (change.url || change.status) draw(tab)
})
storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.saved || changes.aliases)) drawAll()
})
