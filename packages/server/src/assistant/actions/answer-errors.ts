import { formatText, type ReaderTexts } from '@protobase/layout'
import type { FunctionError } from './tool-actions'

/** An error as a client reads it: the input it is about, by its name and label, and its words. */
export type InputError = { input?: string; label?: string; message: string }

/** What an action that did not run answers: a slug, a sentence, and an error per input, as its dialog shows them. */
export const refusalText = (error: string, message: string, errors: readonly InputError[]) => JSON.stringify({ error, message, errors })

/** The app's own words for an error's `code`, its text `errors.<code>` formatted with `params`, when it has them. */
export const appErrorText = (texts: ReaderTexts | undefined, code: string | undefined, params: Record<string, unknown> = {}) => {
  const key = code === undefined ? undefined : `errors.${code}`
  return key !== undefined && texts && Object.hasOwn(texts.messages, key) ? formatText(texts, key, params) : undefined
}

/** A function's errors as its dialog words them, by the app's texts or else their own message, each under the label of the input its `field` names. */
export const functionErrors = (errors: readonly FunctionError[], labels: ReadonlyMap<string, string>, texts: ReaderTexts | undefined): InputError[] =>
  errors.map((error) => {
    const label = error.field === undefined ? undefined : labels.get(error.field)
    return { ...(error.field !== undefined && { input: error.field }), ...(label !== undefined && { label }), message: appErrorText(texts, error.code, error.params) ?? error.message }
  })
