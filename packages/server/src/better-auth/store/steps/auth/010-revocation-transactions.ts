import { ddl } from '../../ddl'
import type { Step } from '../step'

/**
 * The transaction that wrote each token revocation, by its 64-bit id, so a read takes only the entries that committed
 * since the snapshot of the one before (`revocations/revocation-reads.ts`), whatever order their transactions began
 * in. The entries there before this step have none: the first read of each instance takes the whole table.
 */
export const revocationTransactions: Step = {
  step: 10,
  version: 24,
  name: 'revocation_transactions',
  title: 'The transaction of each token revocation, which the reads take the newly committed entries by',
  tables: [],
  statements: ({ table }) => {
    const revocation = table('token_revocation')
    const r = revocation.columns
    return [
      ddl`alter table ${revocation} add column ${r.transaction_id} xid8`,
      ddl`alter table ${revocation} alter column ${r.transaction_id} set default pg_catalog.pg_current_xact_id()`,
      ddl`create index ${revocation.index('token_revocation_transaction_id_idx')} on ${revocation} (${r.transaction_id})`,
    ]
  },
}
