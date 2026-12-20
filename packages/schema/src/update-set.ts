import { hrefField } from './address-template'
import type { ActionInputModel } from './model'

/** The `set` value that writes the moment the server runs the update, such as `{ maintenance_since: '{{@now}}' }`. */
export const nowValue = '{{@now}}'

/** Whether a `set` value is {@link nowValue}, spaces inside the braces allowed. */
export const isNowValue = (value: unknown) => typeof value === 'string' && /^\{\{\s*@now\s*\}\}$/.test(value)

/** The fields of a `set` that get the moment the server runs the update. */
export const nowFields = (set: Record<string, unknown>) => Object.entries(set).flatMap(([field, value]) => (isNowValue(value) ? [field] : []))

/**
 * Why an update's `set` cannot be used: a value that is exactly `{{name}}` must name one of the inputs the action asks
 * for, and never a secret, which the update would store and send back.
 */
export const updateSetErrors = (set: Record<string, unknown>, inputs: ActionInputModel[] = []) =>
  Object.entries(set).flatMap(([field, value]) => {
    const input = typeof value === 'string' ? hrefField(value) : undefined
    if (input === undefined) return []
    const entry = inputs.find((candidate) => candidate.name === input)
    if (!entry) return [`set "${field}" names input "${input}", which it does not ask for`]
    return entry.kind === 'secret' ? [`set "${field}" names secret input "${input}", which an update never writes; ask for it in a flow's dialog, whose button's calls take it`] : []
  })

/**
 * The fields an update writes: a literal as it is, a value that is exactly `{{input}}` as that input's answer, and
 * `{{@now}}` as `now`, the moment the server runs it. A field whose input was hidden has no answer in `values` and is
 * left out, so it keeps what it holds.
 */
export const updateValues = (set: Record<string, unknown>, values: Record<string, unknown>, now: Date) =>
  Object.fromEntries(
    Object.entries(set).flatMap(([field, value]): Array<[string, unknown]> => {
      if (isNowValue(value)) return [[field, now.toISOString()]]
      const input = typeof value === 'string' ? hrefField(value) : undefined
      if (input === undefined) return [[field, value]]
      return Object.hasOwn(values, input) ? [[field, values[input]]] : []
    }),
  )

/** The input whose answer an update's `set` writes into `field`, a value that is exactly `{{input}}`; undefined for any other. */
export const updateSetInput = (set: Record<string, unknown>, field: string) => {
  const value = Object.hasOwn(set, field) ? set[field] : undefined
  return typeof value === 'string' && !isNowValue(value) ? hrefField(value) : undefined
}
