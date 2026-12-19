import { HttpProblem } from '../../problem'
import type { FunctionAnswer, FunctionError } from './tool-actions'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Each error a problem lists that says what is wrong, as the admin app's client reads them
const errorsOf = (value: unknown): FunctionError[] =>
  Array.isArray(value)
    ? value.flatMap((entry): FunctionError[] =>
        isObject(entry) && typeof entry.message === 'string'
          ? [{ message: entry.message, ...(typeof entry.field === 'string' && { field: entry.field }), ...(typeof entry.code === 'string' && { code: entry.code }), ...(isObject(entry.params) && { params: entry.params }) }]
          : [],
      )
    : []

const refusal = (slug: string, message: string, errors: unknown): FunctionAnswer => ({ ok: false, slug, message, errors: errorsOf(errors) })

// A plain `422` answer `{ errors: { <input>: '<message>' } }`, each message about the input it names, as the admin app's client reads it
const inputMessages = (status: number, body: unknown): FunctionError[] | undefined => {
  if (status !== 422 || !isObject(body) || 'type' in body || !isObject(body.errors)) return
  const entries = Object.entries(body.errors)
  return entries.length > 0 && entries.every(([, message]) => typeof message === 'string') ? entries.map(([field, message]) => ({ field, message: message as string })) : undefined
}

const bodyOf = async (response: Response) => {
  const text = await response.text()
  if (text === '' || !(response.headers.get('content-type') ?? '').includes('json')) return null
  return JSON.parse(text) as unknown
}

/**
 * What a function's response says: its JSON body, `null` without one, or the problem it answers below 500, its slug
 * from its `type`, a plain `422` `{ errors: { <input>: '<message>' } }` an `invalid-input` one listing each message by its input. One that fails at 500 or above is thrown as an error the server reports, never shown.
 */
export const functionAnswer = async (name: string, response: Response): Promise<FunctionAnswer> => {
  if (response.status >= 500) throw new Error(`The function "${name}" failed with status ${response.status}`)
  const body = await bodyOf(response)
  if (response.ok) return { ok: true, value: body }
  const messages = inputMessages(response.status, body)
  if (messages) return { ok: false, slug: 'invalid-input', message: messages.map((entry) => entry.message).join('; '), errors: messages }
  const problem = isObject(body) ? body : {}
  const slug = typeof problem.type === 'string' ? (problem.type.split(':').at(-1) ?? '') : ''
  const message = typeof problem.detail === 'string' ? problem.detail : typeof problem.title === 'string' ? problem.title : response.statusText
  return refusal(slug || `status-${response.status}`, message, problem.errors)
}

/** A problem below 500 a function threw, such as its gate's 403, as the answer its route would give; anything else is thrown on. */
export const thrownAnswer = (error: unknown): FunctionAnswer => {
  if (!(error instanceof HttpProblem) || error.status >= 500) throw error
  return refusal(error.slug, error.detail, error.extras.errors)
}
