import { picksProblem, type Picks } from '../picks'
import { badRequest } from '../problem'
import type { Registry } from '../registry'
import type { Session } from '../types'
import type { FunctionOptions } from './define-function'
import type { FunctionAccess } from './on-target'

/** A field of a parsed query or body; undefined for one that is no object or does not hold it. */
export const inputField = (input: unknown, name: string): unknown => (input && typeof input === 'object' && Object.hasOwn(input, name) ? Reflect.get(input, name) : undefined)

// A field whose picks are `undefined` has none, as one left out.
const given = (picks: Partial<Record<string, Picks>>) => Object.entries(picks).filter((entry): entry is [string, Picks] => entry[1] !== undefined)

/** Refuses a function's `picks` at startup: on a public function, or of what no role can be allowed on the records picked. */
export const checkFunctionPicks = (name: string, options: FunctionOptions, find: Registry['find']) => {
  if (!('picks' in options) || !options.picks) return
  // Both also take callers with no role to pick by
  if (options.public || options.supabase) throw new Error(`The function "${name}" has picks, which are checked by the caller's roles: it can be neither public nor supabase`)
  for (const [field, picks] of given(options.picks)) {
    const problem = picksProblem(find(picks.resource)?.model, picks)
    if (problem) throw new Error(`The function "${name}" has picks for "${field}", but ${problem}`)
  }
}

/**
 * Refuses a parsed query or body that picks a record a function's `picks` do not offer the caller. A field left out or
 * null picks none.
 */
export const checkInputPicks = async (access: FunctionAccess | undefined, session: Session, picks: Partial<Record<string, Picks>>, input: { query?: unknown; body?: unknown }) => {
  if (!access?.notOffered) throw new Error("A function's picks are checked against the app's resources, which this call does not have")
  for (const part of ['query', 'body'] as const) {
    const errors: { field: string; message: string }[] = []
    for (const [field, rule] of given(picks)) {
      const value = inputField(input[part], field)
      if (value === undefined || value === null) continue
      const refused = await access.notOffered(session, rule, Array.isArray(value) ? value : [value])
      if (refused.length > 0) errors.push({ field, message: `You can't pick ${refused.map(String).join(', ')}: choose from the records the form offers` })
    }
    if (errors.length > 0) throw badRequest(`invalid-${part}`, errors[0]!.message, { errors })
  }
}
