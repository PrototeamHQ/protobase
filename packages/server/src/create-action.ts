import { actionApplies, scopeValue } from '@protobase/layout'
import { pickView } from '@protobase/schema'
import { createValueFields, createValueInput, flowBody } from '@protobase/schema/internal'
import { withInputErrors } from './action-input-errors'
import { whenReadable } from './action-when-readable'
import type { Deps } from './deps'
import { badRequest, forbidden, HttpProblem, notFound } from './problem'
import { readRecord } from './read-service'
import type { Entry } from './registry'
import type { Session } from './types'
import type { ActionBody } from './action-body'
import { runWrite } from './write-pipeline'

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
 * runs it. An error about a value an input's `{{@form.<input>}}` filled names that input (`withInputErrors`). Resolves
 * to the resource it created in and the record it wrote.
 */
export const runCreateAction = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], body: ActionBody) => {
  const { action, run } = createAction(deps, entry, session, body.action)
  const target = deps.registry.find(run.resource)
  // Startup refuses a create action of a resource the app does not have
  if (!target) throw new Error(`The create action "${action.name}" names resource "${run.resource}", which the app does not have`)
  const asked = new Set((action.inputs ?? []).map((input) => input.name))
  const stray = Object.keys(body.inputs).find((name) => !asked.has(name))
  if (stray !== undefined) throw badRequest('invalid-inputs', `The action "${action.name}" asks for no input "${stray}"`)
  const { record } = await readRecord(deps, entry, session, key)
  if (!createValueFields(run.values).every((name) => Object.hasOwn(record, name))) throw forbidden('create-action-forbidden', `You may not run this create action on this ${entry.name} record`)
  if (!whenReadable(action, entry, record)) throw notFound('There is no such create action')
  if (!actionApplies(action, record)) throw new HttpProblem(409, 'action-does-not-apply', 'Conflict', action.reason ?? `The action "${action.name}" does not apply to this ${entry.name} record`)
  const values = flowBody(run.values, (path) => scopeValue({ stack: [], root: record, form: body.inputs }, path))
  const inputAt = (field: string, path: readonly (string | number)[]) => createValueInput(run.values, field, path)
  const created = await withInputErrors(inputAt, () => runWrite(deps, target, session, { operation: 'create', body: values }))
  return { entry: target, ...created }
}
