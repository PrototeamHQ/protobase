import { badRequest } from './problem'

/** What `POST /{resource}/{key}:create` and `:update` take: the action's name, and the answers to its inputs by name. */
export type ActionBody = { action: string; inputs: Record<string, unknown> }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The name of the `kind` action and its answers, as the body sends them. */
export const actionBody = (body: unknown, kind: 'create' | 'update'): ActionBody => {
  const action = isObject(body) ? body.action : undefined
  if (typeof action !== 'string' || action === '') throw badRequest('invalid-action', `Send the name of the ${kind} action, as { "action": "<name>", "inputs": { ... } }`)
  const inputs = isObject(body) ? (body.inputs ?? {}) : {}
  if (!isObject(inputs)) throw badRequest('invalid-inputs', 'Send the answers to the action\'s inputs as an object, by input name')
  return { action, inputs }
}
