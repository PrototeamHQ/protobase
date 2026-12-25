import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { hasAppRole, notBanned } from '../better-auth/organizations/app-people'
import { ddlText } from '../better-auth/store/ddl'
import { quoteIdent } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'
import { membersPerSend, relaySendGroup, relaySendJob } from './organization-members-sql'
import { relaySchema } from './sessions-sql'

export type AppPeopleTables = {
  users: string
  accounts?: string
  role: string
  roles: readonly string[]
  banned: string
  banExpires: string
  sessions: string
  sessionUser: string
  pin?: { id: string; organizations: string; members: string; organization: string; user: string }
}

export const appPeopleVersion = 1

const update = 'relay_app_people_updated'
const remove = 'relay_app_people_deleted'
const memberUpdate = 'relay_app_people_member_updated'
const memberRemove = 'relay_app_people_member_deleted'
const accountUpdate = `${relaySchema}.app_people_updated()`
const accountDelete = `${relaySchema}.app_people_deleted()`
const memberChanged = `${relaySchema}.app_people_member_removed()`
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

export const appPeopleComment = (tables: AppPeopleTables) => `Protobase relay app people ${appPeopleVersion}: ${JSON.stringify(tables)}`

// Deleting these sessions also revokes their live tokens. Queue their socket closes in the same FIFO as channel sends.
const withdraw = ({ sessions, sessionUser }: AppPeopleTables, affected: string) => `
  for batch in
    with ended as (delete from ${sessions} s where s.${quoteIdent(sessionUser)} in (${affected}) returning s.id)
    select jsonb_agg(id::text) from (
      select id, (row_number() over (order by id) - 1) / ${membersPerSend} as part from ended
    ) parts group by part order by part
  loop
    perform ${jobsSchema}.enqueue('${relaySendJob}', jsonb_build_object('sessions', batch), group_key => '${relaySendGroup}');
  end loop;`

const dollarQuote = (body: string) => {
  let tag = 'app_people'
  while (body.includes(`$${tag}$`)) tag += '_'
  return `$${tag}$${body}$${tag}$`
}

const body = (statements: string, result = 'null') => `returns trigger language plpgsql as ${dollarQuote(`
declare
  batch jsonb;
  pinned boolean := false;
begin
${statements}
  return ${result};
end
`)}`

const pinnedMembersSql = (tables: AppPeopleTables, pin: NonNullable<AppPeopleTables['pin']>) => {
  const org = quoteIdent(pin.organization)
  const user = quoteIdent(pin.user)
  const affected = `select r.${user} from removed r where r.${org} = ${literal(pin.id)}
    and not exists (select from ${pin.members} m where m.${org} = r.${org} and m.${user} = r.${user})`
  return [
    `create or replace function ${memberChanged} ${body(withdraw(tables, affected))}`,
    `do ${dollarQuote(`
begin
  if to_regclass(${literal(pin.members)}) is not null then
    drop trigger if exists ${memberUpdate} on ${pin.members};
    drop trigger if exists ${memberRemove} on ${pin.members};
    create trigger ${memberUpdate} after update on ${pin.members} referencing old table as removed for each statement execute function ${memberChanged};
    create trigger ${memberRemove} after delete on ${pin.members} referencing old table as removed for each statement execute function ${memberChanged};
  end if;
end
`)}`,
  ]
}

/** The account changes that end sockets across every member channel, including explicitly listed channels. */
export const appPeopleSql = (tables: AppPeopleTables) => {
  const { users, accounts, role, roles, banned, banExpires, pin } = tables
  const target = accounts ?? users
  const allowed = (alias: string) => ddlText(notBanned(sql.id(alias, banned), sql.id(alias, banExpires)))
  const granted = (alias: string) => ddlText(hasAppRole(sql.id(alias, role), sql.raw(`array[${roles.map(literal).join(', ')}]::text[]`)))
  // A user view has no row triggers. On its configured key table, check the affected ids through the view after each update.
  const affected = accounts
    ? `select a.id from added a left join ${users} n using (id)
      where n.id is null or not ${allowed('n')} or (not pinned and not (${granted('n')}))`
    : `select o.id from removed o join added n using (id)
      where ${allowed('o')} and (not ${allowed('n')} or (not pinned and ${granted('o')} and not (${granted('n')})))`
  const readPin = pin ? `  if to_regclass(${literal(pin.organizations)}) is not null then
    execute ${literal(`select exists (select from ${pin.organizations})`)} into pinned;
  end if;` : ''
  // The account's foreign keys may already have removed the sessions at AFTER DELETE time.
  const deleteBody = body(withdraw(tables, 'select old.id'), 'old')
  return [
    `create or replace function ${accountUpdate} ${body(`${readPin}\n${withdraw(tables, affected)}`)}`,
    `comment on function ${accountUpdate} is ${literal(appPeopleComment(tables))}`,
    `create or replace function ${accountDelete} ${deleteBody}`,
    `drop trigger if exists ${update} on ${target}`,
    `drop trigger if exists ${remove} on ${target}`,
    `create trigger ${update} after update on ${target} referencing old table as removed new table as added for each statement execute function ${accountUpdate}`,
    `create trigger ${remove} before delete on ${target} for each row execute function ${accountDelete}`,
    `drop function if exists ${memberChanged} cascade`,
    ...(pin ? pinnedMembersSql(tables, pin) : []),
  ]
}

export const dropAppPeopleSql = () =>
  [accountUpdate, accountDelete, memberChanged].map((fn) => `drop function if exists ${fn} cascade`)

export const appPeopleTriggersFound = async (db: Db, member?: string) => (
  await sql<{ schema: string; name: string; table: string; comment: string | null; complete: boolean }>`select n.nspname as schema,
    c.relname as name, c.oid::regclass::text as "table", obj_description(p.oid, 'pg_proc') as comment,
    t.tgenabled in ('O', 'A') and exists (
      select from pg_trigger d where d.tgrelid = c.oid and d.tgname = ${remove} and d.tgenabled in ('O', 'A')
    ) and (to_regclass(${member ?? null}) is null or 2 = (
      select count(*) from pg_trigger m where m.tgrelid = to_regclass(${member ?? null}) and m.tgname in (${memberUpdate}, ${memberRemove}) and m.tgenabled in ('O', 'A')
    )) as complete
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
    join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where pn.nspname = ${relaySchema} and p.proname = 'app_people_updated' and t.tgname = ${update}`.execute(db)
).rows
