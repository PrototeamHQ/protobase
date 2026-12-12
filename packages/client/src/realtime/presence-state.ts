/** One socket's presence, as Phoenix Presence sends it: what it tracked, with the relay's `phx_ref`. */
type Meta = { phx_ref: string; phx_ref_prev?: string; [field: string]: unknown }
type Entry = { metas: Meta[] }
type State = Record<string, Entry>

/** One presence as realtime-js hands it on: what was tracked, with its `presence_ref`. */
export type Presence = { presence_ref: string; [field: string]: unknown }

/** A `presence` listener's payload: a sync, or a key's presences that joined or left, with those it has now. */
export type PresenceEvent =
  | { event: 'sync' }
  | { event: 'join'; key: string; currentPresences: Presence[]; newPresences: Presence[] }
  | { event: 'leave'; key: string; currentPresences: Presence[]; leftPresences: Presence[] }

const presences = (entry: Entry | undefined): Presence[] =>
  (entry?.metas ?? []).map(({ phx_ref, phx_ref_prev: _previous, ...tracked }) => ({ presence_ref: phx_ref, ...tracked }))

const refs = (entry: Entry) => new Set(entry.metas.map((meta) => meta.phx_ref))

const isState = (value: unknown): value is State =>
  typeof value === 'object' && value !== null && Object.values(value).every((entry) => Array.isArray((entry as Entry | null)?.metas))

/**
 * A channel's presences, kept from the relay's `presence_state` and `presence_diff` as Phoenix Presence keeps them: a
 * state replaces what was there, naming who joined and left since, and a diff adds and takes presences by `phx_ref`.
 * Each tells `emit` the joins and leaves and then a sync.
 */
export const presenceState = (emit: (event: PresenceEvent) => void) => {
  let state: State = {}

  const apply = (joins: State, leaves: State) => {
    for (const [key, joined] of Object.entries(joins)) {
      const current = state[key]
      const joinedRefs = refs(joined)
      state[key] = { metas: [...(current?.metas.filter((meta) => !joinedRefs.has(meta.phx_ref)) ?? []), ...joined.metas] }
      emit({ event: 'join', key, currentPresences: presences(current), newPresences: presences(joined) })
    }
    for (const [key, left] of Object.entries(leaves)) {
      const current = state[key]
      if (!current) continue
      const leftRefs = refs(left)
      const remaining = { metas: current.metas.filter((meta) => !leftRefs.has(meta.phx_ref)) }
      if (remaining.metas.length === 0) delete state[key]
      else state[key] = remaining
      emit({ event: 'leave', key, currentPresences: presences(remaining), leftPresences: presences(left) })
    }
    emit({ event: 'sync' })
  }

  // The whole state, as the relay sends it after a join: who is new, and who is gone since what was kept.
  const replace = (next: State) => {
    const joins: State = {}
    const leaves: State = {}
    for (const [key, entry] of Object.entries(state)) if (!next[key]) leaves[key] = entry
    for (const [key, entry] of Object.entries(next)) {
      const current = state[key]
      if (!current) {
        joins[key] = entry
        continue
      }
      const nextRefs = refs(entry)
      const currentRefs = refs(current)
      const joined = entry.metas.filter((meta) => !currentRefs.has(meta.phx_ref))
      const left = current.metas.filter((meta) => !nextRefs.has(meta.phx_ref))
      if (joined.length > 0) joins[key] = { metas: joined }
      if (left.length > 0) leaves[key] = { metas: left }
    }
    apply(joins, leaves)
  }

  return {
    /** A frame of the channel: `presence_state` or `presence_diff`; whether it was one. */
    hear: (event: string, payload: Record<string, unknown>) => {
      if (event === 'presence_state' && isState(payload)) {
        replace(payload)
        return true
      }
      if (event === 'presence_diff' && isState(payload.joins) && isState(payload.leaves)) {
        apply(payload.joins, payload.leaves)
        return true
      }
      return false
    },
    /** Every key's presences, as realtime-js's `presenceState()` gives them. */
    list: () => Object.fromEntries(Object.entries(state).map(([key, entry]) => [key, presences(entry)])),
    /** Forgets everyone, as when the channel was left. */
    clear: () => {
      state = {}
    },
  }
}

export type PresenceState = ReturnType<typeof presenceState>
