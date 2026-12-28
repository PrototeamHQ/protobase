import { sql } from 'kysely'
import type { Db } from '@protobase/query'

/** A check of what deferred triggers do: it reads what they may change, and what it returns checks that once they ran. */
export type CommitCheck = (trx: Db) => Promise<() => Promise<void>>

/**
 * Runs `checks` as the last work of the transaction. The deferred constraints run between their two steps, right before
 * the commit would run them, so writes that only pass together still do.
 */
export const runCommitChecks = async (trx: Db, checks: readonly CommitCheck[]) => {
  if (checks.length === 0) return
  const after: Array<() => Promise<void>> = []
  for (const check of checks) after.push(await check(trx))
  await sql`set constraints all immediate`.execute(trx)
  for (const check of after) await check()
}
