import { guarded } from '../lib/guarded'

type Place = { hash: string; pathname: string; search: string }
type Tab = { state: unknown; replaceState: (state: unknown, unused: string, url: string) => void }
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const key = 'protobase-authorize-link'
const codeSentKey = 'protobase-authorize-code-sent'

const rows = new Map<string, string>()
const memory: Kept = { getItem: (name) => rows.get(name) ?? null, setItem: (name, value) => void rows.set(name, value), removeItem: (name) => void rows.delete(name) }

// Where the browser blocks the tab's storage or it has no room, the page itself keeps the link; only a reload then asks
// for it again.
const tabStorage = (): Kept => guarded(() => window.sessionStorage, undefined) ?? memory

const read = (kept: Kept, name: string) => kept.getItem(name) ?? memory.getItem(name)
const remove = (kept: Kept, name: string) => [kept, memory].forEach((place) => place.removeItem(name))
const store = (kept: Kept, name: string, value: string) => {
  remove(kept, name)
  const stored = guarded(() => {
    kept.setItem(name, value)
    return true
  }, false)
  if (!stored) memory.setItem(name, value)
}

/**
 * The secret of the link this tab opened: from the address, which it takes out of it at once, or kept in this tab from
 * before, as after signing in on the way. It is in the fragment and the tab itself only, so no server, log or
 * `Referer` ever has it. A new link takes the place of the one before.
 */
export const takeAuthorizeSecret = (place: Place = window.location, tab: Tab = window.history, kept: Kept = tabStorage()) => {
  const secret = place.hash.slice(1)
  if (!secret) return read(kept, key) ?? undefined
  tab.replaceState(tab.state, '', `${place.pathname}${place.search}`)
  store(kept, key, secret)
  return secret
}

/** Keeps the secret that takes the link's place once its person proved it is them, so a reload goes on from there. */
export const keepAuthorizeSecret = (secret: string, kept: Kept = tabStorage()) => store(kept, key, secret)

/** Notes that the link emailed its code, so a reload asks for that one instead of sending another. */
export const noteCodeSent = (secret: string, kept: Kept = tabStorage()) => store(kept, codeSentKey, secret)
export const wasCodeSent = (secret: string, kept: Kept = tabStorage()) => read(kept, codeSentKey) === secret

/** Forgets a link that was used or no longer works. */
export const forgetAuthorizeSecret = (kept: Kept = tabStorage()) => {
  remove(kept, key)
  remove(kept, codeSentKey)
}
