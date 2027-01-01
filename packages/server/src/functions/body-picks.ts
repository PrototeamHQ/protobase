import { picksProblem, type Picks } from '../picks'
import { badRequest } from '../problem'
import type { Registry } from '../registry'
import type { Session } from '../types'
import type { FunctionOptions } from './define-function'
import type { FunctionAccess } from './on-target'

/** A field of a parsed body; undefined for a body that is no object or does not hold it. */
export const bodyField = (body: unknown, name: string): unknown => (body && typeof body === 'object' && Object.hasOwn(body, name) ? Reflect.get(body, name) : undefined)

/** Refuses a function's `picks` at startup: on a public function, or of what no role can be allowed on the records picked. */
export const checkFunctionPicks = (name: string, options: FunctionOptions, find: Registry['find']) => {
  if (!('picks' in options) || !options.picks) return
  // Both also take callers with no role to pick by
  if (options.public || options.supabase) throw new Error(`The function "${name}" has picks, which are checked by the caller's roles: it can be neither public nor supabase`)
  for (const [field, picks] of Object.entries(options.picks)) {
    const problem = picksProblem(find(picks.resource)?.model, picks)
    if (problem) throw new Error(`The function "${name}" has picks for "${field}", but ${problem}`)
  }
}

/** Refuses a parsed body that picks a record a function's `picks` do not offer the caller. A field left out or null picks none. */
export const checkBodyPicks = async (access: FunctionAccess | undefined, session: Session, picks: Record<string, Picks>, body: unknown) => {
  if (!access?.notOffered) throw new Error("A function's picks are checked against the app's resources, which this call does not have")
  const errors: { field: string; message: string }[] = []
  for (const [field, rule] of Object.entries(picks)) {
    const value = bodyField(body, field)
    if (value === undefined || value === null) continue
    const refused = await access.notOffered(session, rule, Array.isArray(value) ? value : [value])
    if (refused.length > 0) errors.push({ field, message: `You can't pick ${refused.map(String).join(', ')}: choose from the records the form offers` })
  }
  if (errors.length > 0) throw badRequest('invalid-body', errors[0]!.message, { errors })
}
