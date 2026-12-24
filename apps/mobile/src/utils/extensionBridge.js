/**
 * Keeps the app's tab and the extension's background script on the same page. They share
 * nothing but `storage.local`, with these entries (apps/extension/src/background.js):
 *
 *   inbox:… what the background has saved or removed and nobody has heard of yet, one entry
 *           each, so that adding and taking out never collide
 *   saved   the addresses on the reading list, for the icon in the address bar
 *   server  address and refresh token, so the background can save there itself
 *
 * The app is the owner of `saved` and `server`.
 */
export async function startExtensionBridge(store) {
  const { storage } = globalThis.chrome
  let queue = Promise.resolve()

  async function emptyInbox() {
    const entries = Object.entries(await storage.local.get(null)).filter(([key]) => key.startsWith('inbox:'))
    for (const [key, entry] of entries.sort()) {
      if (entry.removed) await removeByUrl(store, entry.url)
      else await store.addCapturedPage(entry.page)
      await storage.local.remove(key)
    }
  }

  let known = ''
  async function publish() {
    const { baseUrl, refreshToken, approved } = store.settings.server
    const state = {
      saved: store.articles.filter(article => article.isSaved).map(article => article.url),
      server: refreshToken && approved ? { baseUrl, refreshToken } : null,
    }
    const text = JSON.stringify(state)
    if (text === known) return
    known = text
    await storage.local.set(state)
  }

  // One after the other, so that nothing is read twice.
  const run = step => (queue = queue.then(step).catch(err => console.warn('[extension]', err.message)))

  function onChanged(changes, area) {
    if (area !== 'local') return
    if (Object.keys(changes).some(key => key.startsWith('inbox:') && changes[key].newValue)) run(emptyInbox)
    // The background has written to the server itself.
    if (changes.serverChanged) run(() => store.catchUpWithServer())
  }

  await run(emptyInbox)
  await run(publish)
  storage.onChanged.addListener(onChanged)
  const stopWatching = store.$subscribe(() => run(publish), { detached: true })

  return () => {
    storage.onChanged.removeListener(onChanged)
    stopWatching()
  }
}

async function removeByUrl(store, url) {
  const article = store.articles.find(a => a.url === url)
  if (article?.isSaved) await store.toggleSave(article.id)
}
