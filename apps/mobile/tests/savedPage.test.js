import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import SavedPage from '../src/pages/SavedPage.vue'
import { listSearch } from '../src/utils/listSearch.js'

// The pages pull in addMenu.js, which reads the f7 singleton — give it a quiet stand-in.
vi.mock('framework7-vue', () => ({
  theme: { ios: true, md: false },
  f7: {
    actions: { create: vi.fn(() => ({ open: vi.fn() })) },
    params: { touch: { tapHold: false, tapHoldDelay: 750 } },
  },
}))

// The card's own behavior has its own tests — here it only needs to show which
// articles a page hands it, and with which context.
vi.mock('../src/components/ArticleCard.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      name: 'ArticleCard',
      props: ['article', 'sourceLabel', 'context', 'quelled'],
      render() {
        return h('div', { class: 'stub-card', 'data-context': this.context }, this.article.title)
      },
    },
  }
})

const ARTICLES = [
  { id: 's-1', title: 'Saved article', isSaved: true, isArchived: false },
  { id: 'a-1', title: 'Archived article', isSaved: true, isArchived: true },
]

/** The two store getters the pages read, with the real disjoint semantics. */
function fakeStore(articles = ARTICLES) {
  return {
    articles,
    get savedArticles() {
      return this.articles.filter(a => a.isSaved && !a.isArchived)
    },
    get archivedArticles() {
      return this.articles.filter(a => Boolean(a.isArchived))
    },
    getSourceLabel: () => 'source',
    getArticleById: id => ARTICLES.find(a => a.id === id),
  }
}

/**
 * Mount without Framework7: the f7-* components stay unresolved and render as plain
 * elements, which is all a list assertion needs. The warnings that come with that are
 * exactly the expected ones, so they are muted.
 */
function mountPage(component, store = fakeStore()) {
  const host = document.createElement('div')
  document.body.appendChild(host)

  const app = createApp({ render: () => h(component, { f7router: { navigate: vi.fn() } }) })
  app.config.warnHandler = () => {}
  app.config.globalProperties.$store = store
  app.config.globalProperties.$t = key => `[[${key}]]`
  app.mount(host)

  return host
}

/** Presses the switch at the top of the list: "To read" or "Archive". */
async function show(host, segment) {
  const button = [...host.querySelectorAll('.list-switch button')].find(
    el => el.textContent.trim() === `[[list.${segment}]]`,
  )
  button.click()
  await nextTick()
}

const cardsIn = host => [...host.querySelectorAll('.stub-card')]

afterEach(() => {
  listSearch.open = false
  document.body.innerHTML = ''
})

describe('the archive half of the reading list', () => {
  it('renders the archived articles, and only those', async () => {
    const host = mountPage(SavedPage)
    await show(host, 'archive')
    expect(cardsIn(host).map(el => el.textContent)).toEqual(['Archived article'])
  })

  it('hands the card the archive context — that is what makes the swipe say "restore"', async () => {
    const host = mountPage(SavedPage)
    await show(host, 'archive')
    expect(host.querySelector('.stub-card').dataset.context).toBe('archive')
  })

  it('shows its own empty state when nothing is archived', async () => {
    const host = mountPage(SavedPage, fakeStore([]))
    await show(host, 'archive')
    expect(host.textContent).toContain('[[archive.empty]]')
    expect(cardsIn(host)).toEqual([])
  })
})

describe('searching the reading list', () => {
  it('narrows the list by title and says so when nothing is left', async () => {
    listSearch.open = true
    const host = mountPage(SavedPage)
    const input = host.querySelector('input')

    input.value = 'SAVED'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(cardsIn(host)).toHaveLength(1)

    input.value = 'nowhere'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(cardsIn(host)).toEqual([])
    expect(host.textContent).toContain('[[list.noResults]]')
  })

  it('forgets the query when the field is closed — an invisible filter would hide articles', async () => {
    listSearch.open = true
    const host = mountPage(SavedPage)
    const input = host.querySelector('input')
    input.value = 'nowhere'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    listSearch.open = false
    await nextTick()
    await nextTick()
    expect(cardsIn(host)).toHaveLength(1)
  })
})

describe('SavedPage', () => {
  it('shows the reading list without the archived articles', () => {
    const host = mountPage(SavedPage)
    const cards = [...host.querySelectorAll('.stub-card')]

    expect(cards.map(el => el.textContent)).toEqual(['Saved article'])
  })

  it('hands the card the saved context', () => {
    const host = mountPage(SavedPage)
    expect(host.querySelector('.stub-card').dataset.context).toBe('saved')
  })
})
