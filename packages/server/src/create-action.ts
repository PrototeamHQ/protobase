import { actionApplies, scopeValue } from '@protobase/layout'
import { pickView } from '@protobase/schema'
import { createValueFields, flowBody } from '@protobase/schema/internal'
import type { Deps } from './deps'
import { badRequest, forbidden, HttpProblem, notFound } from './problem'
import { readRecord } from './read-service'
import type { Entry } from './registry'
import type { Session } from './types'
import { runWrite } from './write-pipeline'

/** What `POST /{resource}/{key}:create` takes: the create action's name, and the answers to its inputs by name. */
export type CreateActionBody = { action: string; inputs: Record<string, unknown> }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The action's name and its answers, as the body sends them. */
export const createActionBody = (body: unknown): CreateActionBody => {
  const action = isObject(body) ? body.action : undefined
  if (typeof action !== 'string' || action === '') throw badRequest('invalid-action', 'Send the name of the create action, as { "action": "<name>", "inputs": { ... } }')
  const inputs = isObject(body) ? (body.inputs ?? {}) : {}
  if (!isObject(inputs)) throw badRequest('invalid-inputs', 'Send the answers to the action\'s inputs as an object, by input name')
  return { action, inputs }
}

// The caller's view of the resource's create action of that name: per-role views decide who has which
const createAction = (deps: Deps, entry: Entry, session: Session, name: string) => {
  const action = pickView(deps.views, session.user.roles, entry.name)?.actions.find((candidate) => candidate.name === name)
  if (action?.run?.kind !== 'create') throw notFound('There is no such create action')
  return { action, run: action.run }
}

/**
 * Runs the create action `body.action` on a record as the caller (`POST /{resource}/{key}:create`): reads the record as
 * they may read it, fills the action's values from it and the answers to its inputs, and creates the record of the
 * action's resource through the regular create pipeline, so that resource's access rules, checks and hooks decide.
 * Only a caller whose view has the action, who may read the fields its values name and on whose record its `when` holds,
 * runs it. Resolves to the resource it created in and the record it wrote.
 */
export const runCreateAction = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], body: CreateActionBody) => {
  const { action, run } = createAction(deps, entry, session, body.action)
  const target = deps.registry.find(run.resource)
  // Startup refuses a create action of a resource the app does not have
  if (!target) throw new Error(`The create action "${action.name}" names resource "${run.resource}", which the app does not have`)
  const asked = new Set((action.inputs ?? []).map((input) => input.name))
  const stray = Object.keys(body.inputs).find((name) => !asked.has(name))
  if (stray !== undefined) throw badRequest('invalid-inputs', `The action "${action.name}" asks for no input "${stray}"`)
  const { record } = await readRecord(deps, entry, session, key)
  if (!createValueFields(run.values).every((name) => Object.hasOwn(record, name))) throw forbidden('create-action-forbidden', `You may not run this create action on this ${entry.name} record`)
  if (!actionApplies(action, record)) throw new HttpProblem(409, 'action-does-not-apply', 'Conflict', action.reason ?? `The action "${action.name}" does not apply to this ${entry.name} record`)
  const values = flowBody(run.values, (path) => scopeValue({ stack: [], root: record, form: body.inputs }, path))
  const created = await runWrite(deps, target, session, { operation: 'create', body: values })
  return { entry: target, ...created }
}
