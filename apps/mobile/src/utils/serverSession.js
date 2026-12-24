import { ServerSession, isServerConnected } from '@quell-feed/core/server.js'

/**
 * The one connection to the user's Quell Feed server, kept outside the store because it
 * holds the short-lived token and because http.js needs it too (the web app fetches pages
 * through the server).
 */
let session = null

/** Follows the settings: the same session while server and login stay the same. */
export function useServerSession(settings) {
  if (!isServerConnected(settings)) session = null
  else if (session?.baseUrl !== settings.baseUrl || session?.refreshToken !== settings.refreshToken) {
    session = new ServerSession(settings)
  }
  return session
}

export function setServerSession(next) {
  session = next
}

export function getServerSession() {
  if (!session) throw new Error('not_configured')
  return session
}
