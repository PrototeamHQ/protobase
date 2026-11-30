import { sql } from 'kysely'
import { defineJob } from '../../jobs/define-job'
import type { StoreSql } from '../store/store-sql'
import { revocationKeptSeconds } from './revocation-names'

/**
 * Deletes the revocations no token outlives, in two statements of their own, each its own transaction: the first
 * stamps `visible_since` on the entries committed since the last cleanup, the second deletes those stamped more than
 * `revocationKeptSeconds` ago. An entry is kept from when it is first seen committed, so one whose transaction stayed
 * open for long still outlives every token issued before it committed; and as neither statement runs inside a revoking
 * transaction, none deletes an entry that has not committed.
 */
export const cleanRevocations = async (store: StoreSql) => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const kept = sql.raw(`interval '${revocationKeptSeconds} seconds'`)
  await sql`update ${revocation} set ${r.visible_since} = pg_catalog.clock_timestamp() where ${r.visible_since} is null`.execute(store.db)
  await sql`delete from ${revocation} where ${r.visible_since} < pg_catalog.clock_timestamp() - ${kept}`.execute(store.db)
}

/** The cleanup, each minute, on the app's jobs. */
export const revocationCleanupJob = (store: () => Promise<StoreSql>) =>
  defineJob({ name: 'auth.token-revocations-cleanup', schedule: '* * * * *', timeout: '5 minutes', maxAttempts: 1, run: async () => cleanRevocations(await store()) })
