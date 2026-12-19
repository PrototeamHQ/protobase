import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'

/**
 * Whether someone has a page of the app open and in use, `away` when open but idle, by the app's own rule; `offline`
 * once the app's realtime relay says they have none open.
 */
export type Presence = 'online' | 'away' | 'offline'

/** Presence by user id. */
export type PresenceByUser = Readonly<Record<string, Presence>>

/**
 * Holds the latest presence, the relay's (`heard`), so the places that show it read it from one place. It also keeps
 * who the page shows (`show`), whose presence the relay's is read for.
 */
export const createPresenceStore = () => {
  let latest: PresenceByUser | undefined
  const listeners = new Set<() => void>()
  const shown = new Map<string, number>()
  const shownListeners = new Set<() => void>()


  return {
    get: () => latest,
    /** The relay's presence, as `followPresence` reads and hears it. */
    heard: (presence: PresenceByUser | undefined) => {
      if (presence === latest) return
      latest = presence
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Says the page shows these people, such as a members list, until the returned function is called. */
    show: (people: readonly string[]) => {
      const added = people.filter((person) => !shown.has(person))
      for (const person of people) shown.set(person, (shown.get(person) ?? 0) + 1)
      if (added.length > 0) for (const listener of [...shownListeners]) listener()
      return () => {
        for (const person of people) {
          const left = (shown.get(person) ?? 1) - 1
          if (left > 0) shown.set(person, left)
          else shown.delete(person)
        }
      }
    },
    /** The people the page shows now. */
    shown: () => [...shown.keys()],
    /** Hears each time the page starts to show someone it did not. */
    onShown: (listener: () => void) => {
      shownListeners.add(listener)
      return () => void shownListeners.delete(listener)
    },
  }
}

export type PresenceStore = ReturnType<typeof createPresenceStore>

export const PresenceContext = createContext<PresenceStore | undefined>(undefined)

const nobody = () => () => {}
const none = () => undefined

/** The app's presence by user id, undefined in an app that gives none (see `PresenceProvider`). */
export const usePresence = () => {
  const store = useContext(PresenceContext)
  return useSyncExternalStore(store?.subscribe ?? nobody, store?.get ?? none, store?.get ?? none)
}

/** Says the page shows these people's presence while it is drawn, so the relay's presence is read for them. */
export const useShownPeople = (people: readonly string[]) => {
  const store = useContext(PresenceContext)
  const listed = [...new Set(people)].sort().join('\n')
  useEffect(() => {
    if (!store || listed === '') return
    return store.show(listed.split('\n'))
  }, [store, listed])
}

/** One person's presence, from presence by user id: nothing for someone it leaves out. */
export const presenceOf = (presence: PresenceByUser | undefined, userId: string): Presence | undefined =>
  presence && Object.hasOwn(presence, userId) ? presence[userId] : undefined
