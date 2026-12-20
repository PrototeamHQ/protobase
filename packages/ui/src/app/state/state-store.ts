/**
 * State a block tree reads, held outside React: `get` reads one path of it, such as `valid` of `@form.valid`, and
 * `subscribe` hears each change. A reader picks the paths it wants and draws again only when one of those changes, as
 * a nanostores map read by its keys does (see `use-state-values.ts`).
 */
export type StateStore = { subscribe: (listener: () => void) => () => void; get: (names: readonly string[]) => unknown }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

// A path's value in the state, its own entries only, so `constructor` reads nothing
const readPath = (state: unknown, names: readonly string[]) => names.reduce<unknown>((at, name) => (isObject(at) && Object.hasOwn(at, name) ? at[name] : undefined), state)

/** A store of one state object, `S`, its paths read by name; `set` tells its readers only when it holds another state. */
export const createStateStore = <S>(initial: S) => {
  let state = initial
  const listeners = new Set<() => void>()
  const store = {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get: (names: readonly string[]) => readPath(state, names),
    current: () => state,
    set: (next: S) => {
      if (Object.is(next, state)) return
      state = next
      for (const listener of listeners) listener()
    },
    update: (change: (current: S) => S) => store.set(change(state)),
  }
  return store
}

export type OwnStateStore<S> = ReturnType<typeof createStateStore<S>>
