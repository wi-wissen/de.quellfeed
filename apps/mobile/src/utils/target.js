/**
 * Where this build runs: 'native' (Android, iOS), 'web' (served by a Quell Feed server) or
 * 'extension' (a tab of the browser extension). Set by the Vite mode, see .env.*.
 */
export const TARGET = import.meta.env.VITE_TARGET || 'native'
export const isWebApp = TARGET === 'web'
export const isExtension = TARGET === 'extension'

/**
 * The extension may fetch feeds and pages only after the browser has asked its user. The
 * browser allows that question only right after a click, so this has to be the first thing
 * a click handler does. Elsewhere, and once granted, there is no question.
 */
export async function askForWebAccess() {
  if (!isExtension) return true
  return globalThis.chrome.permissions.request({ origins: ['*://*/*'] }).catch(() => false)
}
