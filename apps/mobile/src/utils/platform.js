import { theme } from 'framework7-vue'

/**
 * Whether Framework7 runs in its Material (Android) theme. Settled before the first page
 * is created.
 *
 * Only for what the two platforms place differently (a FAB instead of a navbar button, a
 * search field on top instead of one behind a tab bar button). Looks belong into app.css.
 */
export function isMaterial() {
  return Boolean(theme.md)
}
