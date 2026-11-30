import { sql, type RawBuilder } from 'kysely'
import { tableId } from '../../../names/identifiers'
import { revocationKeptSeconds, revocationRoutine, revocationTriggers } from '../../../revocations/revocation-names'
import { ddl } from '../../ddl'
import type { MigrationNames, Step } from '../step'

const now = sql.raw('pg_catalog.clock_timestamp()')

// The parts every trigger function shares: the tables, a function's name beside them, and the call of `revoke`, which
// each revoking statement makes with the rows it ends, `(user id, session id)`, a null session for all of the user's.
const parts = ({ table }: MigrationNames) => {
  const revocation = table('token_revocation')
  const fn = (name: string) => tableId(revocation.schema, revocationRoutine(revocation.name, name))
  return {
    revocation,
    revision: table('token_revision'),
    revoke: (rows: RawBuilder<unknown>) =>
      ddl`perform ${fn('revoke')}(revoked.users, revoked.sessions) from (select coalesce(array_agg(one.user_id), '{}') as users, coalesce(array_agg(one.session_id), '{}') as sessions from (${rows}) as one (user_id, session_id)) as revoked`,
    fn,
    trigger: (name: string) => revocationRoutine(revocation.name, name),
  }
}

// What `revoke` does: raises the revision of each user once, in the order of their ids, so two statements over the
// same users never wait on one another the other way round; writes an entry for each row at that revision; and deletes
// the entries no token outlives, so the table holds about a day of them. The revision rows stay locked until the
// transaction commits, so a later revocation of a user waits for it and theirs commit in the order of their revisions.
// A deadlock or serialization failure, as with a transaction that locked the same users in another order before,
// rolls back only this and tries again after a pause, up to five times, then fails the statement: a revocation is
// never dropped.
const revokeFunction = (names: MigrationNames) => {
  const { revocation, revision, fn, trigger } = parts(names)
  const r = revocation.columns
  const kept = sql.raw(`interval '${revocationKeptSeconds} seconds'`)
  return [
    ddl`create function ${fn('revoke')}(users text[], sessions text[]) returns void language plpgsql as $$
declare
  attempt integer := 0;
begin
  if cardinality(users) = 0 then
    return;
  end if;
  loop
    begin
      with raised as (
        insert into ${revision} (id, ${revision.columns.rev})
          select raising.id, 1 from (select distinct one.user_id as id from unnest(users) as one (user_id)) as raising order by raising.id
        on conflict (id) do update set ${revision.columns.rev} = ${revision}.${revision.columns.rev} + 1
        returning id, ${revision.columns.rev} as rev
      )
      insert into ${revocation} (${r.user_id}, ${r.session_id}, ${r.rev}, ${r.revoked_at})
        select one.user_id, one.session_id, raised.rev, ${now} from unnest(users, sessions) as one (user_id, session_id) join raised on raised.id = one.user_id;
      exit;
    exception when deadlock_detected or serialization_failure then
      attempt := attempt + 1;
      if attempt >= 5 then
        raise;
      end if;
      -- The transaction this one gave way to takes the rows first.
      perform pg_catalog.pg_sleep(0.1 * attempt);
    end;
  end loop;
  delete from ${revocation} where ${r.revoked_at} < pg_catalog.clock_timestamp() - ${kept};
end
$$`,
    // An entry takes its id and its time as its transaction commits, so the reads, which go by both, see entries in
    // about the order they commit, however long the transaction stayed open.
    ddl`create function ${fn('committing')}() returns trigger language plpgsql as $$
begin
  update ${revocation} set id = pg_catalog.nextval(pg_catalog.pg_get_serial_sequence(${sql.lit(String(revocation))}, 'id')), ${r.revoked_at} = ${now} where id = new.id;
  return null;
end
$$`,
    ddl`create constraint trigger ${trigger('committing')} after insert on ${revocation} deferrable initially deferred for each row execute function ${fn('committing')}()`,
  ]
}

/**
 * The token revocations: one entry for a session that ended, and one for a user whose roles, ban or memberships changed
 * or who was deleted, at the user's revision it raised (`token_revision`). A token's `rev` claim is the user's revision
 * when it was issued, read before what it carries, so an entry at a higher revision refuses it
 * (`revocations/revocation-reads.ts`). Triggers write them whatever made the change: a sign-out of one or every
 * device, a password change, a stopped staff session, a ban, an admin or SQL. The user table's triggers are left out
 * when it is one Protobase did not make, which `revocations/revocation-reads.ts` reads as no triggers.
 */
export const tokenRevocations: Step = {
  step: 7,
  version: 20,
  name: 'token_revocations',
  title: 'The token revocations, and the triggers that write them as sessions end and users change',
  tables: ['token_revocation', 'token_revision'],
  statements: (names) => {
    const { revocation, revision, revoke, fn, trigger } = parts(names)
    const r = revocation.columns
    const session = names.table('session')
    const user = names.table('user')
    const u = user.columns
    return [
      ddl`create table ${revocation} (
  id bigint generated by default as identity primary key,
  ${r.user_id} text not null,
  ${r.session_id} text,
  ${r.rev} bigint not null,
  ${r.revoked_at} timestamptz not null
)`,
      ddl`create index ${revocation.index('token_revocation_revoked_at_idx')} on ${revocation} (${r.revoked_at})`,
      ddl`create table ${revision} (
  id text primary key,
  ${revision.columns.rev} bigint not null
)`,
      ...revokeFunction(names),
      // Sessions are deleted rather than marked, so the delete stands for the end.
      ddl`create function ${fn('session_ended')}() returns trigger language plpgsql as $$
begin
  ${revoke(ddl`select ended.${session.columns.user_id}::text, ended.id::text from ended`)};
  return null;
end
$$`,
      ddl`create trigger ${trigger(revocationTriggers.session)} after delete on ${session} referencing old table as ended for each statement execute function ${fn('session_ended')}()`,
      ...names.userDdl([
        // For each statement, as an update of many users, such as a role given to everyone, writes one batch.
        ddl`create function ${fn('user_changed')}() returns trigger language plpgsql as $$
begin
  ${revoke(ddl`select changed.id::text, null::text from was join changed on changed.id = was.id
    where ${sql.join(
      [u.role, u.banned, u.ban_expires].map((column) => ddl`was.${column} is distinct from changed.${column}`),
      sql` or `,
    )}`)};
  return null;
end
$$`,
        ddl`create trigger ${trigger(revocationTriggers.user)} after update on ${user} referencing old table as was new table as changed for each statement execute function ${fn('user_changed')}()`,
        ddl`create function ${fn('users_deleted')}() returns trigger language plpgsql as $$
begin
  ${revoke(ddl`select gone.id::text, null::text from gone`)};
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
      const { revoke, fn, trigger } = parts(names)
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
    ${revoke(ddl`select distinct added.${m.user_id}::text, null::text from added`)};
  elsif tg_op = 'DELETE' then
    ${revoke(ddl`select distinct removed.${m.user_id}::text, null::text from removed`)};
  else
    ${revoke(ddl`select distinct moved.id, null::text from removed join added on added.id = removed.id
      cross join lateral (values (removed.${m.user_id}::text), (added.${m.user_id}::text)) as moved (id)
      where ${changed}`)};
  end if;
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
