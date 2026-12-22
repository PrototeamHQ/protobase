import { actionApplies } from '@protobase/layout'
import { pickView } from '@protobase/schema'
import { updateSetInput, updateValues } from '@protobase/schema/internal'
import { withInputErrors } from './action-input-errors'
import { whenReadable } from './action-when-readable'
import type { ActionBody } from './action-body'
import type { Deps } from './deps'
import { badRequest, HttpProblem, notFound } from './problem'
import { readRecord } from './read-service'
import type { Entry } from './registry'
import type { Session } from './types'
import { runWrite } from './write-pipeline'

// The caller's view of the resource's update action of that name: per-role views decide who has which
const updateAction = (deps: Deps, entry: Entry, session: Session, name: string) => {
  const action = pickView(deps.views, session.user.roles, entry.name)?.actions.find((candidate) => candidate.name === name)
  if (action?.run?.kind !== 'update') throw notFound('There is no such update action')
  return { action, run: action.run }
}

/**
 * Runs the update action `body.action` on a record as the caller (`POST /{resource}/{key}:update`, with the ETag the
 * caller saw as `If-Match`): reads the record as they may read it, checks the action's `when` on it, and writes its `set`
 * through the regular update pipeline, so the resource's access rules, checks and hooks decide. A value that is exactly
 * `{{input}}` writes that input's answer, and `{{@now}}` the moment the server runs it; an error about such a field names
 * that input (`withInputErrors`). Resolves to the record it wrote.
 */
export const runUpdateAction = async (deps: Deps, entry: Entry, session: Session, key: (string | number)[], body: ActionBody, ifMatch: string | null) => {
  const { action, run } = updateAction(deps, entry, session, body.action)
  const asked = new Set((action.inputs ?? []).map((input) => input.name))
  const stray = Object.keys(body.inputs).find((name) => !asked.has(name))
  if (stray !== undefined) throw badRequest('invalid-inputs', `The action "${action.name}" asks for no input "${stray}"`)
  const { record } = await readRecord(deps, entry, session, key)
  if (!whenReadable(action, entry, record)) throw notFound('There is no such update action')
  if (!actionApplies(action, record)) throw new HttpProblem(409, 'action-does-not-apply', 'Conflict', action.reason ?? `The action "${action.name}" does not apply to this ${entry.name} record`)
  const write = () => runWrite(deps, entry, session, { operation: 'update', key, body: updateValues(run.values, body.inputs, new Date()), ifMatch })
  return withInputErrors((field) => updateSetInput(run.values, field), write)
}
