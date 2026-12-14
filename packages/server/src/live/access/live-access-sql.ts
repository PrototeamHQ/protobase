import { relaySchema } from '../../relay/sessions-sql'

/** The one row naming the live tokens' access id, and the SHA-256 of the config code it was recorded for. */
export const liveAccessTable = `${relaySchema}.live_access`

/**
 * The table of the access id: one row, which a release's `migrate` writes again, with a new id, when the config code's
 * hash differs from the one it holds.
 */
export const liveAccessTableSql = `create schema if not exists ${relaySchema};
create table if not exists ${liveAccessTable} (
  one boolean primary key default true check (one),
  id text not null,
  config text not null
);`

/** The session a revocation in `changes.revocations` names to end every live token sealed under access id `id`. */
export const accessRevocation = (id: string) => `access:${id}`
