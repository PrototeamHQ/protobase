import { withStatementTimeout, type ScopedDb } from '@protobase/query'
import { allOrNothing } from '../workflows/all-or-nothing'
import { assistantRecords, type ToolRecords } from '../assistant/records'
import { wakeDispatch } from '../changes/actor'
import type { Deps } from '../deps'
import { scheduleRemovedFiles } from '../files/attach'
import type { ScheduledDelete } from '../files/cleanup-schedule'
import type { Session } from '../types'

export type { ListParams, RecordPage } from '../assistant/records'

/**
 * The app's resources as the caller: their access rules, row filters, tenant scope, validation and write hooks apply as
 * in the REST API. A refusal or a missing record rejects with an `HttpProblem`, which becomes the function's response
 * when it is not caught.
 */
export type FunctionRecords = Omit<ToolRecords, 'batch' | 'maxBatchOperations' | 'aggregate'>

/** `FunctionRecords` over the admin's resources for `session`; the batch and the aggregate are the tools' alone. */
export const callerRecords = (deps: Deps, session: Session): FunctionRecords => {
  const { batch: _batch, aggregate: _aggregate, ...records } = assistantRecords(deps, session)
  return records
}

export type TargetRecords = { records: FunctionRecords; committed: () => Promise<void> }

/**
 * `callerRecords` reading and writing in the open transaction `db`. Calls run one after another, each in a savepoint, so
 * a refusal the handler catches leaves the transaction usable. `committed` does what must wait for the commit: it
 * schedules the deletes of the files the writes removed, and has their events delivered.
 */
export const targetRecords = (deps: Deps, session: Session, db: ScopedDb): TargetRecords => {
  const removed: ScheduledDelete[] = []
  const trx = db.unscoped('records apply the access rules and tenant of each resource themselves')
  const files = deps.files && { ...deps.files, schedule: { ...deps.files.schedule, add: async (deletes: ScheduledDelete[]) => void removed.push(...deletes) } }
  let last: Promise<unknown> = Promise.resolve()
  const next = <Args extends unknown[], T>(call: (...args: Args) => Promise<T>) => (...args: Args) => {
    const result = last.then(() => allOrNothing(trx, () => withStatementTimeout(trx, deps.statementTimeoutMs, () => call(...args))))
    last = result.catch(() => undefined)
    return result
  }
  const { list, get, create, update, delete: remove, softDeleteField } = callerRecords({ ...deps, db: trx, ...(files && { files }) }, session)
  return {
    records: { list: next(list), get: next(get), create: next(create), update: next(update), delete: next(remove), softDeleteField },
    committed: async () => {
      await scheduleRemovedFiles(deps, removed)
      wakeDispatch(deps)
    },
  }
}
