import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import de from '../src/i18n/de.js'
import en from '../src/i18n/en.js'

const SRC = join(import.meta.dirname, '..', 'src')

function read(...parts) {
  return readFileSync(join(SRC, ...parts), 'utf8')
}

/**
 * Three tabs: the reading list first (it is what the app opens on), the feeds, the
 * settings. The archive is the other half of the reading list — a switch in SavedPage,
 * covered by savedPage.test.js — and not a tab.
 */
describe('the tab bar', () => {
  const app = read('App.vue')

  it('has exactly three tabs, the reading list first', () => {
    const tabs = [...app.matchAll(/\{ id: '([\w-]+)', icon: '[\w-]+', label: '([\w.]+)' \}/g)]
    expect(tabs.map(m => m[1])).toEqual(['view-saved', 'view-feed', 'view-settings'])
    expect(tabs.map(m => m[2])).toEqual(['nav.saved', 'nav.feed', 'nav.settings'])
  })

  it('backs every tab with a view of its own, and starts on the reading list', () => {
    for (const [id, url] of [
      ['view-saved', '/saved/'],
      ['view-feed', '/'],
      ['view-settings', '/settings/'],
    ]) {
      expect(app).toMatch(new RegExp(`<f7-view id="${id}"[^>]*url="${url}"`))
    }
    expect(app).toMatch(/<f7-view id="view-saved" tab main tab-active/)
  })

  it('has a label for each tab in both languages', () => {
    for (const key of ['feed', 'saved', 'settings']) {
      expect(de.nav[key], `de nav.${key}`).toBeTruthy()
      expect(en.nav[key], `en nav.${key}`).toBeTruthy()
    }
  })

  it('keeps the tab bar visible on the settings index, which is a tab itself', () => {
    expect(read('pages', 'settings', 'SettingsPage.vue')).not.toContain('hidesTabbar')
  })
})

/**
 * The app reopens on the tab the user last had open. Source-level pins for the three
 * ordering rules that make it correct: restore happens before the splash lifts (no
 * feed flashing by), the remember-listener attaches only after the restore (the
 * initial feed show must not overwrite the stored value), and only real tab ids are
 * ever written.
 */
describe('the last tab is remembered', () => {
  const app = read('App.vue')

  it('restores before the splash lifts', () => {
    expect(app.indexOf('await this.restoreLastTab()')).toBeGreaterThan(-1)
    expect(app.indexOf('await this.restoreLastTab()')).toBeLessThan(app.indexOf('this.hideSplashScreen()'))
  })

  it('only accepts the two reading tabs, reading and writing', () => {
    expect(app).toContain("const TAB_IDS = ['view-saved', 'view-feed']")
    expect(app).toMatch(/TAB_IDS\.includes\(lastTab\)/)
    expect(app).toMatch(/TAB_IDS\.includes\(tabEl\?\.id\)/)
  })

  it('starts remembering only after the restore', () => {
    const restore = app.slice(app.indexOf('async restoreLastTab'))
    expect(restore.indexOf('f7.tab.show')).toBeLessThan(restore.indexOf("f7.on('tabShow'"))
  })

  it('cleans its listener up with the component', () => {
    expect(app).toContain("f7.off('tabShow', this.onTabShow)")
  })
})

/**
 * The native toast after a share-intent save used to interpolate the article title —
 * too long for a device toast. The short key carries the verdict, the page keeps the
 * detailed sentence.
 */
describe('the share toast', () => {
  it('the App uses the short key, without a title', () => {
    const app = read('App.vue')
    expect(app).toContain("$t('addLink.addedShort')")
    expect(app).not.toContain("$t('addLink.added',")
  })

  it('the AddLink page keeps the detailed sentence', () => {
    const page = read('pages', 'AddLinkPage.vue')
    expect(page).toContain("$t('addLink.added',")
  })

  it('both keys exist in both languages, and the short one really is short', () => {
    for (const locale of [de, en]) {
      expect(locale.addLink.added).toContain('{title}')
      expect(locale.addLink.addedShort).toBeTruthy()
      expect(locale.addLink.addedShort).not.toContain('{title}')
      expect(locale.addLink.addedShort.length).toBeLessThan(30)
    }
  })
})
