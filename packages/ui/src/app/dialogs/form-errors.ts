import { isApiError } from '@protobase/client'
import { formatText, type ReaderTexts } from '@protobase/layout'

/**
 * One error a dialog's form shows: under the input `field` names, or in its error container. `code` words it through
 * the app's texts under `errors.<code>`, formatted with `params`; without that text, `message` shows. `failure` is a
 * failure that is no API problem, such as a lost connection, which the error banner words.
 */
export type FormError = { field?: string; code?: string; params?: Record<string, unknown>; message: string; failure?: unknown }

/**
 * The errors of a failed read or call: each of a problem's `errors`, by the field it names, or, for a problem without
 * them, the problem itself, its type's slug as its code and its detail as its message.
 */
export const failureErrors = (error: unknown): FormError[] => {
  if (!isApiError(error)) return [{ message: error instanceof Error ? error.message : String(error), failure: error }]
  const listed = error.errors.map((entry): FormError => ({ ...(entry.field && { field: entry.field }), ...(entry.code && { code: entry.code }), ...(entry.params && { params: entry.params }), message: entry.message }))
  return listed.length > 0 ? listed : [{ code: error.slug, message: error.message }]
}

/** An error's words: the app's text `errors.<code>` with its params, else `fallback` (a built-in wording), else its message. */
export const errorText = (error: FormError, texts: ReaderTexts | undefined, fallback?: string) => {
  const key = error.code === undefined ? undefined : `errors.${error.code}`
  if (key !== undefined && texts && Object.hasOwn(texts.messages, key)) return formatText(texts, key, (error.params ?? {}) as Record<string, string | number | boolean | null>)
  return fallback ?? error.message
}

/** The errors by the input they name, among `inputs`, and the rest, which the form's error container shows. */
export const placedErrors = (errors: readonly FormError[], inputs: ReadonlySet<string>) => {
  // Without a prototype, so an input may be called `constructor`
  const byInput: Record<string, FormError[]> = Object.create(null)
  const rest: FormError[] = []
  for (const error of errors) {
    if (error.field !== undefined && inputs.has(error.field)) (byInput[error.field] ??= []).push(error)
    else rest.push(error)
  }
  return { byInput, rest }
}

/**
 * Where each error came from, so it clears when its source changes: an input's check, a read's answer, or the last
 * call. `said` holds the reads' refusals an input says itself, such as a `FileInput` with `failure="line"`: they hold
 * the button as any read's do, and show only where the input says them.
 */
export type ErrorSources = { checks: FormError[]; reads: Record<string, FormError[]>; call: FormError[]; said?: Record<string, FormError[]> }

/** The errors open in the form: those of its reads and last call, and the checks of the inputs that draw, as a hidden one holds nothing up. */
export const openErrors = (sources: ErrorSources, drawn: ReadonlySet<string>) => [...sources.checks.filter((error) => error.field === undefined || drawn.has(error.field)), ...Object.values(sources.reads).flat(), ...sources.call]

/** Whether the form's errors hold its button: an input's check or a read's problem does, the last call's does not, so a new submit retries it. */
export const holdsButton = (sources: ErrorSources, drawn: ReadonlySet<string>) => openErrors({ ...sources, call: [] }, drawn).length > 0 || Object.values(sources.said ?? {}).some((errors) => errors.length > 0)
