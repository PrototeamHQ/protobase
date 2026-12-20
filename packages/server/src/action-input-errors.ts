import { HttpProblem } from './problem'

/** The input whose answer an action wrote into `field`, at `path` inside its JSON value, or undefined. */
export type InputAt = (field: string, path: readonly (string | number)[]) => string | undefined

type Entry = { field?: unknown; path?: unknown }

const pathOf = (entry: Entry) => (Array.isArray(entry.path) ? entry.path.filter((key): key is string | number => typeof key === 'string' || typeof key === 'number') : [])

// The problem with each error about a value an input filled naming that input as `input`; any other error as it is
const placed = (error: unknown, inputAt: InputAt) => {
  if (!(error instanceof HttpProblem) || !Array.isArray(error.extras.errors)) return error
  const errors = (error.extras.errors as Entry[]).map((entry) => {
    const input = typeof entry.field === 'string' ? inputAt(entry.field, pathOf(entry)) : undefined
    return input === undefined ? entry : { ...entry, input }
  })
  return new HttpProblem(error.status, error.slug, error.title, error.detail, { ...error.extras, errors }, error.headers)
}

/**
 * `run`, the write of an action with inputs, with each error of a problem it throws about a value one of its inputs
 * filled (a field check, a `.validate()` rule, a declared database check) naming that input as `input`, so the dialog
 * shows the message under it. Errors no input filled keep only their field.
 */
export const withInputErrors = async <T>(inputAt: InputAt, run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    throw placed(error, inputAt)
  }
}
