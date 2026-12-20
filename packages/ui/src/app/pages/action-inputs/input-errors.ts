import { isApiError, type ApiError } from '@protobase/client'
import type { ActionInputModel, ActionModel } from '@protobase/schema'

// A create or update action's errors are about the fields of the record it writes, so only the input the server names
// for one places it; another action's are about the inputs themselves, by their field.
const writesRecord = (action: ActionModel) => action.run?.kind === 'create' || action.run?.kind === 'update'

// An API error's messages by the input each is about
const apiEntries = (error: ApiError, byField: boolean) =>
  error.errors.flatMap((entry) => {
    const name = entry.input ?? (byField ? entry.field : undefined)
    return name === undefined ? [] : [[name, entry.message] as const]
  })

/**
 * The messages of a failed action about its inputs, by input name, the first for each: an API error's whose
 * `input` names one, as the server does for a value of the record a create or update action writes that an
 * input filled; or, for any other action, an API error's whose field is an input's name. Empty when none is about an
 * input.
 */
export const inputErrors = (error: unknown, action: ActionModel & { inputs: ActionInputModel[] }): Record<string, string> => {
  const names = new Set(action.inputs.map((input) => input.name))
  const entries = isApiError(error) ? apiEntries(error, !writesRecord(action)) : []
  const found: Record<string, string> = {}
  for (const [name, message] of entries) if (names.has(name) && !Object.hasOwn(found, name)) found[name] = message
  return found
}
