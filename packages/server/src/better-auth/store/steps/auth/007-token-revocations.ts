import { sql } from 'kysely'
import { tableId } from '../../../names/identifiers'
import { revocationKeptSeconds, revocationRoutine, revocationTriggers } from '../../../revocations/revocation-names'
import { ddl } from '../../ddl'
import type { MigrationNames, Step } from '../step'

// The parts every trigger function shares: the table, a function's name beside it, the write of a batch of entries, and
// the delete of the entries no token outlives, which each revoking statement runs, so the table holds about a day of
// revocations.
const parts = ({ table }: MigrationNames) => {
  const revocation = table('token_revocation')
  const r = revocation.columns
  const kept = sql.raw(`interval '${revocationKeptSeconds} seconds'`)
  return {
    revocation,
    // One writer at a time, until it commits, takes ids: so ids commit in order, and an id a read sees has every lower
    // one committed before it (`revocations/revocation-reads.ts`). Only a batch with entries waits for the lock.
    write: (entries: ReturnType<typeof ddl>) => ddl`if exists (${entries}) then
    perform pg_catalog.pg_advisory_xact_lock(${sql.lit(String(revocation))}::regclass::oid::bigint);
    insert into ${revocation} (${r.user_id}, ${r.session_id}, ${r.revoked_at}) ${entries};
  end if`,
    purge: ddl`delete from ${revocation} where ${r.revoked_at} < pg_catalog.clock_timestamp() - ${kept}`,
    fn: (name: string) => tableId(revocation.schema, revocationRoutine(revocation.name, name)),
    trigger: (name: string) => revocationRoutine(revocation.name, name),
  }
}

const now = sql.raw('pg_catalog.clock_timestamp()')

// The entries of each user once: `distinct` before the time is added, as each row's own clock reading tells them apart.
const usersOnce = (users: ReturnType<typeof ddl>) => ddl`select once.id, null::text, ${now} from (select distinct ${users}) as once (id)`

/**
 * The token revocations: one entry for a session that ended, and one for a user whose roles, ban or memberships changed
 * or who was deleted, which refuses their tokens issued before it commits (its id against a token's `rev` claim,
 * `revocations/revocation-reads.ts`). Triggers write them whatever made the change: a sign-out of one or every device, a
 * password change, a stopped staff session, a ban, an admin or SQL. `revoked_at` is the time of the change itself, by
 * which the entry goes a day later. The user table's triggers are left out when it is one Protobase did not make, which `revocations/revocation-reads.ts` reads as no triggers.
 */
export const tokenRevocations: Step = {
  step: 7,
  version: 20,
  name: 'token_revocations',
  title: 'The token revocations, and the triggers that write them as sessions end and users change',
  tables: ['token_revocation'],
  statements: (names) => {
    const { revocation, write, purge, fn, trigger } = parts(names)
    const r = revocation.columns
    const session = names.table('session')
    const user = names.table('user')
    const u = user.columns
    return [
      ddl`create table ${revocation} (
  id bigint generated always as identity primary key,
  ${r.user_id} text not null,
  ${r.session_id} text,
  ${r.revoked_at} timestamptz not null
)`,
      ddl`create index ${revocation.index('token_revocation_user_id_idx')} on ${revocation} (${r.user_id}, id)`,
      ddl`create index ${revocation.index('token_revocation_revoked_at_idx')} on ${revocation} (${r.revoked_at})`,
      // Sessions are deleted rather than marked, so the delete stands for the end.
      ddl`create function ${fn('session_ended')}() returns trigger language plpgsql as $$
begin
  ${write(ddl`select ended.${session.columns.user_id}::text, ended.id::text, ${now} from ended`)};
  ${purge};
  return null;
end
$$`,
      ddl`create trigger ${trigger(revocationTriggers.session)} after delete on ${session} referencing old table as ended for each statement execute function ${fn('session_ended')}()`,
      ...names.userDdl([
        // For each statement, as an update of many users, such as a role given to everyone, writes one batch.
        ddl`create function ${fn('user_changed')}() returns trigger language plpgsql as $$
begin
  ${write(ddl`select changed.id::text, null, ${now} from was join changed on changed.id = was.id
    where ${sql.join(
      [u.role, u.banned, u.ban_expires].map((column) => ddl`was.${column} is distinct from changed.${column}`),
      sql` or `,
    )}`)};
  ${purge};
  return null;
end
$$`,
        ddl`create trigger ${trigger(revocationTriggers.user)} after update on ${user} referencing old table as was new table as changed for each statement execute function ${fn('user_changed')}()`,
        ddl`create function ${fn('users_deleted')}() returns trigger language plpgsql as $$
begin
  ${write(ddl`select gone.id::text, null, ${now} from gone`)};
  ${purge};
  return null;
end
$$`,
        ddl`create trigger ${trigger('users_deleted')} after delete on ${user} referencing old table as gone for each statement execute function ${fn('users_deleted')}()`,
      ]),
    ]
  },
  adds: {
    // A membership added, changed or ended changes the roles and organizations of its user's tokens. Written again when
    // organizations come back on after their tables were archived: the functions stayed, the member table is new.
    organizations: (names) => {
      const { write, purge, fn, trigger } = parts(names)
      const member = names.table('member')
      const m = member.columns
      const changed = sql.join(
        [m.organization_id, m.user_id, m.role, m.app_roles].map((column) => ddl`removed.${column} is distinct from added.${column}`),
        sql` or `,
      )
      return [
        // For each statement, as an organization deleted with its members or an app role given to many, one batch.
        ddl`create or replace function ${fn('members_moved')}() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    ${write(usersOnce(ddl`added.${m.user_id}::text from added`))};
  elsif tg_op = 'DELETE' then
    ${write(usersOnce(ddl`removed.${m.user_id}::text from removed`))};
  else
    ${write(usersOnce(ddl`moved.id from removed join added on added.id = removed.id
      cross join lateral (values (removed.${m.user_id}::text), (added.${m.user_id}::text)) as moved (id)
      where ${changed}`))};
  end if;
  ${purge};
  return null;
end
$$`,
        ...(['members_added', 'members_removed', 'members_changed'] as const).map((name) => ddl`drop trigger if exists ${trigger(name)} on ${member}`),
        ddl`create trigger ${trigger('members_added')} after insert on ${member} referencing new table as added for each statement execute function ${fn('members_moved')}()`,
        ddl`create trigger ${trigger('members_removed')} after delete on ${member} referencing old table as removed for each statement execute function ${fn('members_moved')}()`,
        ddl`create trigger ${trigger('members_changed')} after update on ${member} referencing old table as removed new table as added for each statement execute function ${fn('members_moved')}()`,
      ]
    },
  },
}
