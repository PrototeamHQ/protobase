/** The schema of the limits every process serving the app shares, named for what it holds. */
export const limitsSchema = 'limits'

/** The takes of each key in its current window: one row per key, which a take opens again once its window ended. */
export const takesTable = `"${limitsSchema}"."takes"`

// Step 1 of `limitsModule`: frozen once released, as every step is.
/**
 * The takes table: the key's SHA-256, the takes counted in its window and when that window ends, indexed for the pruning
 * of the ended ones.
 */
export const limitsTableSql = () => `create schema if not exists "${limitsSchema}";

create table if not exists ${takesTable} (
  "key" bytea primary key,
  "count" integer not null,
  "expires_at" timestamptz not null
);

create index if not exists "takes_expires_at" on ${takesTable} ("expires_at");`
