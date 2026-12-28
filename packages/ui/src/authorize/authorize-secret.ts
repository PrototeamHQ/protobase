type Place = { hash: string; pathname: string; search: string }
type Tab = { state: unknown; replaceState: (state: unknown, unused: string, url: string) => void }
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const key = 'protobase-authorize-link'

/**
 * The secret of the link this tab opened: from the address, which it takes out of it at once, or kept in this tab from
 * before, as after signing in on the way. It is in the fragment and the tab's own storage only, so no server, log or
 * `Referer` ever has it. A new link takes the place of the one before.
 */
export const takeAuthorizeSecret = (place: Place = window.location, tab: Tab = window.history, kept: Kept = window.sessionStorage) => {
  const secret = place.hash.slice(1)
  if (!secret) return kept.getItem(key) ?? undefined
  kept.setItem(key, secret)
  tab.replaceState(tab.state, '', `${place.pathname}${place.search}`)
  return secret
}

/** Keeps the secret that takes the link's place once its person proved it is them, so a reload goes on from there. */
export const keepAuthorizeSecret = (secret: string, kept: Kept = window.sessionStorage) => kept.setItem(key, secret)

/** Forgets a link that was used or no longer works. */
export const forgetAuthorizeSecret = (kept: Kept = window.sessionStorage) => kept.removeItem(key)
