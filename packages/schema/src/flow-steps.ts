import { fillPlaceholders, parseTemplatePath, templatePlaceholders, wholePlaceholder } from './template-path'
import type { FlowStep } from './model'

// The steps of a flow action: which dialog each opens and which function each calls, and a call's body filled from the
// record, the dialog's inputs (`@form`) and its function reads (`@data`).

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  return isObject(value) ? Object.values(value).flatMap(strings) : []
}

/** The paths of every `{{…}}` in a call's body, as written. */
export const bodyPaths = (body: Record<string, unknown> | undefined) => strings(body ?? {}).flatMap(templatePlaceholders)

/**
 * Why a flow's steps cannot run: none at all, a step that is neither `{ dialog }` nor `{ call }`, a slot that holds no
 * path, or a call that reads `@form` or `@data` before any dialog asked for them.
 */
export const flowStepErrors = (steps: readonly FlowStep[]): string[] => {
  if (steps.length === 0) return ['a flow takes at least one step']
  let dialogs = 0
  return steps.flatMap((step, index) => {
    const at = `step ${index + 1}`
    const keys = Object.keys(step)
    if ('dialog' in step) {
      dialogs += 1
      if (keys.length !== 1 || typeof step.dialog !== 'string' || step.dialog === '') return [`${at}: a dialog step is { dialog: '<name>' }`]
      return []
    }
    if (!('call' in step) || typeof step.call !== 'string' || step.call === '' || keys.some((key) => key !== 'call' && key !== 'body')) return [`${at}: a step is { dialog: '<name>' } or { call: '<function>', body? }`]
    if (step.body !== undefined && !isObject(step.body)) return [`${at}: "body" is an object of the values the call posts`]
    return bodyPaths(step.body).flatMap((path) => {
      const parsed = parseTemplatePath(path)
      if (!parsed) return [`${at}: "{{${path}}}" holds no path; write a field's name, @form.<input> or @data.<name>.<key>`]
      const reads = parsed.kind === 'data' && (parsed.variable === 'form' || parsed.variable === 'data')
      return reads && dialogs === 0 ? [`${at}: "{{${path}}}" reads a dialog, and no dialog step comes before this call`] : []
    })
  })
}

const hasValue = (value: unknown) => value !== undefined && value !== null

const textOf = (value: unknown) => (!hasValue(value) ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

// Only a whole slot without a value is left out, of a list or an object; a `null` the body writes is posted as it is
const emptySlot = (item: unknown, filled: unknown) => typeof item === 'string' && wholePlaceholder(item) !== undefined && !hasValue(filled)

const fillValue = (value: unknown, lookup: (path: string) => unknown): unknown => {
  if (typeof value === 'string') {
    const whole = wholePlaceholder(value)
    return whole === undefined ? fillPlaceholders(value, (path) => textOf(lookup(path))) : lookup(whole)
  }
  if (Array.isArray(value))
    return value.flatMap((item) => {
      const filled = fillValue(item, lookup)
      return emptySlot(item, filled) ? [] : [filled]
    })
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]): Array<[string, unknown]> => {
      const filled = fillValue(item, lookup)
      return emptySlot(item, filled) ? [] : [[key, filled]]
    }),
  )
}

/**
 * A call's body with its slots filled by `lookup`: a value that is one whole slot keeps the value's type, so `'{{id}}'`
 * stays a number, and is left out, key and all, when the slot has no value, as is an item of a list; a slot inside
 * longer text is filled as text.
 */
export const flowBody = (body: Record<string, unknown> | undefined, lookup: (path: string) => unknown) => fillValue(body ?? {}, lookup) as Record<string, unknown>
