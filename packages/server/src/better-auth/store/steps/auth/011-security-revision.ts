import { sql } from 'kysely'
import { tableId } from '../../../names/identifiers'
import { revocationRoutine } from '../../../revocations/revocation-names'
import { ddl } from '../../ddl'
import type { Step } from '../step'

/** A generation for long-lived device decisions. Ordinary session revocations must leave other devices alone. */
export const securityRevision: Step = {
  step: 11,
  version: 25,
  name: 'security_revision',
  title: 'The security revision of each account, including changes made outside sign-in',
  tables: [],
  statements: ({ table, userDdl }) => {
    const revision = table('token_revision')
    const r = revision.columns
    const entries = table('token_revocation')
    const e = entries.columns
    const user = table('user')
    const u = user.columns
    const account = table('account')
    const a = account.columns
    const trigger = revocationRoutine(revision.name, 'secure')
    const fn = tableId(revision.schema, trigger)
    // Remember user-wide revocations separately from session sign-outs. A role or membership change calls
    // for a new local decision. A ban or a changed address or credential ends the connection for good.
    return [
      ddl`alter table ${revision} add column ${r.security} uuid, add column ${r.access_rev} bigint`,
      ddl`create function ${fn}() returns trigger language plpgsql as $$
begin
  if tg_nargs = 0 then
    update ${revision} set ${r.access_rev} = ${r.rev} where id = new.${e.user_id} and ${r.security} is not null;
  else
    update ${revision} set ${r.security} = pg_catalog.gen_random_uuid()
      where id = ((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> tg_argv[0])
        and ${r.security} is not null;
  end if;
  return null;
end
$$`,
      ddl`create trigger ${trigger} after insert on ${entries} for each row
        when (new.${e.session_id} is null and new.${e.user_id} is not null) execute function ${fn}()`,
      ...userDdl([ddl`create trigger ${trigger} after update on ${user} for each row
        when (old.${u.banned} is distinct from new.${u.banned} or old.${u.ban_expires} is distinct from new.${u.ban_expires}
          or old.${u.email} is distinct from new.${u.email} or old.${u.email_verified} is distinct from new.${u.email_verified})
        execute function ${fn}('id')`]),
      ddl`create trigger ${revocationRoutine(revision.name, 'password_added')} after insert on ${account} for each row
        when (new.${a.password} is not null) execute function ${fn}(${sql.lit(a.user_id.name)})`,
      ddl`create trigger ${revocationRoutine(revision.name, 'password_removed')} after delete on ${account} for each row
        when (old.${a.password} is not null) execute function ${fn}(${sql.lit(a.user_id.name)})`,
      ddl`create trigger ${trigger} after update on ${account} for each row
        when (old.${a.password} is distinct from new.${a.password}) execute function ${fn}(${sql.lit(a.user_id.name)})`,
    ]
  },
  adds: {
    two_factor: ({ table, userDdl }) => {
      const revision = table('token_revision')
      const trigger = revocationRoutine(revision.name, 'secure')
      const factor = table('user').columns.two_factor_enabled
      return userDdl([ddl`create trigger ${revocationRoutine(revision.name, 'factor')} after update on ${table('user')} for each row
        when (old.${factor} and new.${factor} is not true) execute function ${tableId(revision.schema, trigger)}('id')`])
    },
  },
}
