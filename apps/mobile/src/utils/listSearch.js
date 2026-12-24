import { reactive } from 'vue'

/**
 * iOS keeps search behind a round button next to the tab bar (App.vue), but the field it
 * opens sits in the list pages — two component trees that share only this flag. Material
 * shows the field all the time and never reads it.
 */
export const listSearch = reactive({ open: false })

/** Case-insensitive match over what a card shows: the title and the source. */
export function matchesQuery(article, sourceLabel, query) {
  const needle = String(query || '')
    .trim()
    .toLowerCase()
  if (!needle) return true
  return `${article.title || ''} ${sourceLabel || ''}`.toLowerCase().includes(needle)
}
