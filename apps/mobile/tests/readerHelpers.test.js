import { beforeEach, describe, expect, it, vi } from 'vitest'
import { matchesQuery } from '../src/utils/listSearch.js'
import { readingMinutes } from '@quell-feed/core/readingTime.js'
import { toggleArchiveWithUndo } from '../src/utils/archiveUndo.js'

let toast
vi.mock('framework7-vue', () => ({
  f7: {
    toast: {
      create: options => {
        toast = options
        return { open: vi.fn() }
      },
    },
  },
}))

describe('matchesQuery', () => {
  const article = { title: 'Die Nacht der Falter' }
  it('looks at title and source, ignoring case and stray spaces', () => {
    expect(matchesQuery(article, 'Spektrum', ' falter ')).toBe(true)
    expect(matchesQuery(article, 'Spektrum', 'SPEK')).toBe(true)
    expect(matchesQuery(article, 'Spektrum', 'heise')).toBe(false)
  })
  it('lets everything through without a query, and survives missing fields', () => {
    expect(matchesQuery(article, 'Spektrum', '')).toBe(true)
    expect(matchesQuery({}, null, 'x')).toBe(false)
  })
})

describe('readingMinutes', () => {
  it('counts words, not markup or scripts', () => {
    const words = 'wort '.repeat(720)
    expect(readingMinutes(`<p class="a b c">${words}</p><script>${words}</script>`)).toBe(3)
  })
  it('never claims zero minutes for a short text, and nothing without one', () => {
    expect(readingMinutes('<p>Kurz.</p>')).toBe(1)
    expect(readingMinutes('')).toBe(0)
    expect(readingMinutes(undefined)).toBe(0)
  })
})

describe('toggleArchiveWithUndo', () => {
  const t = key => key
  let store
  beforeEach(() => {
    store = { archiveArticle: vi.fn(), unarchiveArticle: vi.fn(), toggleSave: vi.fn() }
  })

  it('archives, and undo puts the article back on the list', async () => {
    await toggleArchiveWithUndo(store, t, { id: '1', isSaved: true, isArchived: false })
    expect(store.archiveArticle).toHaveBeenCalledWith('1')
    expect(toast.text).toBe('archive.archived')

    await toast.on.closeButtonClick()
    expect(store.unarchiveArticle).toHaveBeenCalledWith('1')
    expect(store.toggleSave).not.toHaveBeenCalled()
  })

  it('undo also takes back the saving that archiving a feed article implied', async () => {
    await toggleArchiveWithUndo(store, t, { id: '1', isSaved: false, isArchived: false })
    await toast.on.closeButtonClick()
    expect(store.toggleSave).toHaveBeenCalledWith('1')
  })

  it('restores, and undo archives again', async () => {
    await toggleArchiveWithUndo(store, t, { id: '1', isSaved: true, isArchived: true })
    expect(store.unarchiveArticle).toHaveBeenCalledWith('1')
    await toast.on.closeButtonClick()
    expect(store.archiveArticle).toHaveBeenCalledWith('1')
  })
})
