import type { HeldDisable } from '@protobase/layout'

/** One record of a list, as its action sees it: whether the view lets it run there, why not, and the block's disables that hold on it. */
export type ListEntry<T> = { record: T; runs: boolean; why?: string; held: HeldDisable[] }

/** An action the block offers on one record instead, such as asking again. */
export type ListOffer<T> = { offer: string; record: T }

/**
 * Whether a list's action runs, and on which records: on those the view lets it run on and no `disable` of the block
 * holds on, the ready ones; with `all`, only once every record is. It is held back, with each reason once and the
 * offers of the disables that hold, when `all` finds a record not ready, or when a `disable` leaves it none to run on;
 * a record the view leaves out gives its own `why`. It `looksEnabled` when every reason is a disable that only explains.
 * With none ready and no `disable` holding, `on` is empty and the view's own fallback decides.
 */
export const listReadiness = <T>(entries: ListEntry<T>[], all: boolean): { on: T[]; blocked?: { reasons: string[]; offers: ListOffer<T>[]; looksEnabled?: true } } => {
  const ready = entries.filter((entry) => entry.runs && entry.held.length === 0)
  const waiting = entries.filter((entry) => !ready.includes(entry))
  const held = waiting.some((entry) => entry.held.length > 0)
  if (!(all && waiting.length > 0) && !(ready.length === 0 && held)) return { on: ready.map((entry) => entry.record) }
  const reasons = waiting.flatMap((entry) => (entry.held.length > 0 ? entry.held.map((one) => one.reason) : entry.why === undefined ? [] : [entry.why]))
  const offers = waiting.flatMap((entry) => [...new Set(entry.held.flatMap((one) => one.offer ?? []))].map((offer) => ({ offer, record: entry.record })))
  const explains = waiting.every((entry) => entry.held.length > 0 && entry.held.every((one) => one.looksEnabled === true))
  return { on: [], blocked: { reasons: [...new Set(reasons)], offers, ...(explains && { looksEnabled: true as const }) } }
}
