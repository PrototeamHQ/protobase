import type { ScopedDb } from '@protobase/query'
import { parseCapability } from '@protobase/schema/internal'
import { forbidden } from '../problem'
import { actionRows, type ActionAccess } from '../record-grants/actions'
import type { Picks } from '../picks'
import { targetKey } from '../record-grants/path'
import type { Session } from '../types'
import type { FunctionRecords, TargetRecords } from './records'

export type FunctionAccess = ActionAccess & {
  /** A targeted handler's `records`, in the transaction that holds its target. */
  targetRecords?: (session: Session, db: ScopedDb) => TargetRecords
  /** Those of these keys that a picker of such records does not offer the caller (`notOffered`). */
  notOffered?: (session: Session, picks: Picks, keys: readonly unknown[]) => Promise<unknown[]>
}

/** Runs `run` in a transaction that holds the target record, once the caller may run `capability`'s action on it. */
export const onTarget = async (access: FunctionAccess | undefined, session: Session, capability: string, key: unknown, db: ScopedDb, run: (db: ScopedDb, records: FunctionRecords) => Promise<Response>) => {
  const { name, action } = parseCapability(capability)
  const entry = access?.findResource?.(name)
  if (!access?.targetRecords || !entry?.model.recordGrants?.actions.includes(action)) throw forbidden('function-forbidden', 'This call needs a record target')
  const parts = targetKey(entry, key)
  const { response, committed } = await db.transaction().execute(async (transaction) => {
    const scoped = transaction as unknown as ScopedDb
    const [row] = await actionRows(scoped, access, session, entry, [parts], [action], true)
    if (!row?.allowed[0]) throw forbidden('function-forbidden', 'You may not run this action on this record')
    const { records, beforeCommit, committed } = access.targetRecords!(session, scoped)
    const response = await run(scoped, records)
    await beforeCommit()
    return { response, committed }
  })
  await committed()
  return response
}
