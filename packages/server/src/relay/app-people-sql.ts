import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'
import { membersPerSend, relaySendGroup } from './organization-members-sql'
import { relaySchema } from './sessions-sql'

/** The ordered queue for sends and access changes in an app's people audience. */
export const relayPeopleSendJob = 'relay.people-send'

export type AppPeopleTables = {
  accounts: string
  sources: readonly { table: string; columns: readonly string[] }[]
  sessions: { table: string; user: string }
  roles?: readonly string[]
  external?: true
  pin?: { id: string; members: string; organization: string; user: string }
}

export const appPeopleVersion = 5

const changeFunction = `${relaySchema}.app_people_updated`
const changed = `${changeFunction}()`
const functions = [changed, `${relaySchema}.app_people_deleted()`, `${relaySchema}.app_people_member_removed()`]
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

export const appPeopleComment = (tables: AppPeopleTables) => `Protobase relay app people ${appPeopleVersion}: ${JSON.stringify(tables)}`

// Statements can change many accounts and queue their ids without reading any sign-in sessions.
const queue = (affected: string) => `
  for batch in select jsonb_agg(id order by id) from (
    select id, (row_number() over (order by id) - 1) / ${membersPerSend} as part
    from (select distinct ids.id::text as id from (${affected}) ids) people
  ) parts group by part order by part
  loop
    perform ${jobsSchema}.enqueue('${relayPeopleSendJob}', jsonb_build_object('people', batch), group_key => '${relaySendGroup}');
  end loop;`

const dollarQuote = (body: string) => {
  let tag = 'app_people'
  while (body.includes(`$${tag}$`)) tag += '_'
  return `$${tag}$${body}$${tag}$`
}

const body = (tables: AppPeopleTables, statements: string) => `returns trigger language plpgsql${tables.external ? ' security definer set search_path = pg_catalog, pg_temp' : ''} as ${dollarQuote(`
declare
  batch jsonb;
begin
${statements}
  return null;
end
`)}`

type Watch = { table: string; name: string; event: 'insert' | 'update' | 'delete'; optional?: boolean; affected: string }

const watches = ({ accounts, sources, pin }: AppPeopleTables): Watch[] => [
  ...sources.flatMap(({ table, columns }): Watch[] => {
    const changedColumns = columns.map(quoteIdent).map((col) => `o.${col} is distinct from n.${col}`).join(' or ')
    const hasValue = columns.map(quoteIdent).map((col) => `${col} is not null`).join(' or ')
    return [
      { table, name: 'relay_app_people_updated', event: 'update', affected: `select id from removed o full join added n using (id)
        where o.id is null or n.id is null or ${changedColumns}` },
      ...(table === accounts ? [] : ([
        { table, name: 'relay_app_people_inserted', event: 'insert', affected: `select id from added where ${hasValue}` },
        { table, name: 'relay_app_people_extra_deleted', event: 'delete', affected: `select id from removed where ${hasValue}` },
      ] satisfies Watch[])),
    ]
  }),
  ...(pin ? (['insert', 'update', 'delete'] as const).map((event) => {
    const organization = quoteIdent(pin.organization)
    const user = quoteIdent(pin.user)
    const pairs = (relation: string) => `select ${user} as id from ${relation} where ${organization} = ${literal(pin.id)}`
    const affected = event === 'insert' ? pairs('added') : event === 'delete' ? pairs('removed') :
      `(${pairs('added')} except ${pairs('removed')}) union (${pairs('removed')} except ${pairs('added')})`
    return { table: pin.members, name: `relay_app_people_member_${event === 'insert' ? 'added' : event + 'd'}`, event, optional: true, affected }
  }) : []),
]

const triggerSql = ({ table, name, event, optional }: Watch, index: number) => {
  const change = `referencing ${[
    ...(event !== 'insert' ? ['old table as removed'] : []),
    ...(event !== 'delete' ? ['new table as added'] : []),
  ].join(' ')} for each statement execute function ${changeFunction}('${index}')`
  const create = `create trigger ${name} after ${event} on ${table} ${change}`
  if (!optional) return create
  return `do ${dollarQuote(`begin
    if to_regclass(${literal(table)}) is not null then
      ${create};
    end if;
  end`)}`
}

/** Queue a refresh when roles, bans or pinned membership change. Account deletion already ends sign-in sessions. */
export const appPeopleSql = (tables: AppPeopleTables) => {
  const watched = watches(tables)
  // Each trigger reads only the changed rows from its own transition tables.
  const cases = watched.map(({ affected }, index) => `when '${index}' then ${queue(affected)}`)
  // Only accounts with retained sign-in sessions can already have sockets. Use the same ordered reconciliation as a role change.
  const { table, user } = tables.sessions
  const existing = queue(`select ${quoteIdent(user)} as id from ${table}`)
  return [
    ...dropAppPeopleSql(),
    `create function ${changed} ${body(tables, `case tg_argv[0]\n${cases.join('\n')}\nend case;`)}`,
    `revoke execute on function ${changed} from public`,
    `comment on function ${changed} is ${literal(appPeopleComment(tables))}`,
    ...watched.map(triggerSql),
    `do ${dollarQuote(`declare batch jsonb;\nbegin\n${existing}\nend`)}`,
  ]
}

export const dropAppPeopleSql = () => functions.map((fn) => `drop function if exists ${fn} cascade`)

export const appPeopleTriggersFound = async (db: Db, tables?: AppPeopleTables) => {
  const expected = tables ? watches(tables).map(({ table, name, optional }) => ({ relation: table, name, optional: optional ?? false })) : []
  const { rows } = await sql<{ schema: string; name: string; table: string; comment: string | null; complete: boolean }>`select n.nspname as schema,
    c.relname as name, c.oid::regclass::text as "table",
    obj_description(p.oid, 'pg_proc') as comment,
    not exists (
      select from jsonb_to_recordset(${JSON.stringify(expected)}::jsonb) as e(relation text, name text, optional boolean)
      where (not e.optional or to_regclass(e.relation) is not null)
        and not exists (select from pg_trigger other where other.tgrelid = to_regclass(e.relation)
          and other.tgname = e.name and other.tgenabled in ('O', 'A'))
    ) as complete
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
    join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where pn.nspname = ${relaySchema} and p.proname = 'app_people_updated' and t.tgname = 'relay_app_people_updated'
    order by c.oid`.execute(db)
  return rows
}
