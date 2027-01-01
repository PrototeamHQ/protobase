import { isApiError } from '@protobase/client'
import { fieldErrors } from '../app/field-errors'

/**
 * Where a refused form says what is wrong: `underFields` when a field the page `shows` has a problem, which it shows
 * itself, and above Send as the whole `error` without one, or as the `messages` of what no shown field is about, such as
 * a field the form hides, so no refusal goes unsaid.
 */
export const formFailure = (error: unknown, shows: (field: string) => boolean): { underFields: boolean; above?: { error: unknown } | { messages: string[] } } => {
  if (!isApiError(error) || !Object.keys(fieldErrors(error)).some(shows)) return { underFields: false, above: { error } }
  const messages = error.errors.filter(({ field }) => !field || !shows(field)).map(({ message }) => message)
  return { underFields: true, ...(messages.length > 0 && { above: { messages } }) }
}
