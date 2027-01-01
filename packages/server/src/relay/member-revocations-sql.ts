import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import type { StoreNames } from '../better-auth/store/store-names'
import { quoteIdent, tableSql } from '../changes/capture-sql'
import { liveTokenSeconds } from '../live/token/live-subject'
import { resourceEntry, statementsDigest } from '../schema-modules/resource-difference'
import type { ModuleInput, ResourceReplaceable } from '../schema-modules/schema-module'
import type { RelayModels } from './relay-models'
import { revocationsTableExists } from './session-revocations-sql'

type Watch = { table: string; pairs: (from: string, except?: string) => string }
type Input = { watches: { table: string; update: string; before: string; all: string }[]; holders: string }
// Stands in `all` for the table a truncate names, which may be one partition of the watched table.
const truncated = '\u0000'
const column = (model: ResourceModel, name: string) => quoteIdent(model.fields[name]!.column)
const active = (model: ResourceModel) => model.softDelete ? `t.${column(model, model.softDelete)} is null` : 'true'

// Each row grants (channel, tenant, person). Diff the statement's two sets, including moves and soft deletes.
// A null list reaching a whole organization grants one pair per current member of that organization.
export const memberRevocationsInput = (relay: RelayModels, models: readonly ResourceModel[], store: StoreNames) => {
  const watches: Watch[] = []
  const member = store.names.tables.member
  const sessions = store.names.table('session')
  const tokens = store.names.tables.personal_access_token
  const holders = [sessions, ...(tokens ? [tokens] : [])].map((table) =>
    `select ${table.columns.user_id}::text as person from ${table} where ${table.columns.expires_at} is null or ${table.columns.expires_at} > now()`).join(' union ')
  for (const [name, { listed, members }] of relay.channels) {
    if (listed) {
      const { model, field, tenant, audience } = listed
      const key = column(model, model.primaryKey[0]!)
      const group = model.tenant ? `t.${column(model, model.tenant)}::text` : 'null::text'
      const list = column(model, field)
      // Compare just the active channel, tenant and list before expanding either side. An unrelated
      // update on an organization-wide channel must never read that organization's members.
      const records = (from: string) => `select t.${key}::text as channel, ${group} as tenant, t.${list}::jsonb as ids from ${from} t where ${active(model)}`
      // Without organizations a null list reaches the app's people, each of whom reads with a token of these holders.
      const everyone = member
        ? `select m.${member.columns.user_id}::text from ${member} m where c.ids is null and m.${member.columns.organization_id}::text = c.tenant`
        : `select h.person from (${holders}) h where c.ids is null`
      const shared = tenant || audience ? `union all ${everyone}` : ''
      watches.push({ table: tableSql(model), pairs: (from, except) =>
        `select c.channel, c.tenant, u.person from (${records(from)}${except ? ' except ' + records(except) : ''}) c cross join lateral (
          select jsonb_array_elements_text(case when jsonb_typeof(c.ids) = 'array' then c.ids else '[]'::jsonb end) ${shared}
        ) u(person)` })
    }
    if (members) {
      const { model, field, user } = members
      const group = model.tenant ? `t.${column(model, model.tenant)}::text` : 'null::text'
      watches.push({ table: tableSql(model), pairs: (from) =>
        `select t.${column(model, field)}::text, ${group}, t.${column(model, user)}::text from ${from} t where ${active(model)}` })
      // The channel's own record moves to another tenant or goes while its members' rows stay. Diff the records first,
      // so an unrelated update never reads the members.
      const channel = models.find((one) => one.name === name)!
      const tenant = channel.tenant ? `t.${column(channel, channel.tenant)}::text` : 'null::text'
      const records = (from: string) => `select t.${column(channel, channel.primaryKey[0]!)} as id, ${tenant} as tenant from ${from} t where ${active(channel)}`
      watches.push({ table: tableSql(channel), pairs: (from, except) =>
        `select c.id::text as channel, c.tenant, u.person from (${records(from)}${except ? ' except ' + records(except) : ''}) c cross join lateral (
          select t.${column(model, user)}::text from ${tableSql(model)} t where t.${column(model, field)} = c.id and ${active(model)}
        ) u(person)` })
    }
  }
  if (!watches.length) return
  if (member) watches.push({ table: String(member), pairs: (from) =>
    `select m.${member.columns.organization_id}::text, null::text, m.${member.columns.user_id}::text from ${from} m` })
  const input: Input = { holders, watches: watches.map(({ table, pairs }) => ({
    table, update: `${pairs('removed', 'added')} except ${pairs('added', 'removed')}`, before: pairs('removed'), all: pairs(truncated).replaceAll('%', '%%').replaceAll(truncated, '%1$s'),
  })) }
  return { live_members: { sessions: { table: { ...(sessions.schema && { schema: sessions.schema }), name: sessions.name }, input } } }
}

const changed = 'relay.live_members_changed()'
const grants = 'relay.live_member_grants'
const partitions = 'relay.cover_live_member_partitions()'
const drop = `drop function if exists ${changed} cascade;\ndrop function if exists ${partitions}`
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`
const events = {
  update: 'after update on %s referencing old table as removed new table as added',
  delete: 'after delete on %s referencing old table as removed',
  truncate: 'before truncate on %s',
}

const triggerSql = (index: number, event: string, clause: string) =>
  `create trigger relay_live_${index}_${event} ${clause} for each statement execute function relay.live_members_changed('${index}')`

const triggers = ({ watches }: Input) => watches.flatMap(({ table }, index) => Object.entries(events).map(([event, clause]) =>
  triggerSql(index, event, clause.replace('%s', () => table))))

// Postgres puts no statement trigger on a partition, and a write that names one fires only its own. Each partition
// takes the triggers it lacks here: as the migration is applied, and at each later `migrate` for one attached since.
const coverPartitions = ({ watches }: Input) => `
declare
  missing record;
begin
  for missing in
    select tree.relid::regclass as part, w.trigger
    from (values ${watches.flatMap(({ table }, index) => Object.entries(events).map(([event, clause]) =>
      `(${literal(table)}, 'relay_live_${index}_${event}', ${literal(triggerSql(index, event, clause))})`)).join(',\n      ')}) w(root, name, trigger)
    cross join lateral pg_partition_tree(w.root::regclass) tree
    where tree.level > 0 and not exists (select from pg_trigger t where t.tgrelid = tree.relid and t.tgname = w.name)
  loop
    execute format(missing.trigger, missing.part);
  end loop;
end`

const removed = ({ watches }: Input) => watches.map(({ update, before, all }, index) =>
  `when '${index}' then
      if tg_op = 'UPDATE' then
        ids := array(select person from (${update}) gone(channel, tenant, person));
      elsif tg_op = 'DELETE' then
        ids := array(select person from (${before}) gone(channel, tenant, person));
      else
        execute format(${literal(`select array(select person from (${all}) gone(channel, tenant, person))`)}, tg_relid::regclass) into ids;
      end if;`).join('\n    ')

// The trigger runs as its owner: a writer needs no rights on the auth store, `relay` or `changes`. Its names resolve as
// they do for the migration, whose search path it keeps, with the writer's temporary tables last so none stands in.
const keepSearchPath = `do $path$ begin
  execute 'alter function ${changed} set search_path = ' || array_to_string(array(
    select quote_ident(name) from unnest('pg_catalog'::name || current_schemas(false) || 'pg_temp'::name) name), ', ');
end $path$`

// Access is the config id, the person's live revision and their id. Raise only the live revision, independently of
// the sign-in token revision. Concurrent withdrawals serialize on the same row and each revokes its predecessor.
const write = ({ revisions, revision }: ModuleInput['names'], input: Input) => {
  const body = `
declare
  ids text[];
begin
  if not ${revocationsTableExists} then return null; end if;
  case tg_argv[0]
    ${removed(input)}
  end case;
  if cardinality(ids) = 0 then return null; end if;
  delete from changes.revocations where exp <= extract(epoch from clock_timestamp());
  with raised as (
    insert into ${revisions} as r (id, ${revision}, live_rev)
      select distinct person, 0, 1 from unnest(ids) person where person is not null order by person
    on conflict (id) do update set live_rev = coalesce(r.live_rev, 0) + 1
    returning id, live_rev
  )
  insert into changes.revocations (sid, exp)
    select 'access:' || a.id || ':' || (r.live_rev - 1) || ':' || r.id,
      ceil(extract(epoch from clock_timestamp()))::bigint + ${2 * liveTokenSeconds}
    from raised r cross join relay.live_access a;
  return null;
end`
  // A release also revokes the current grant of every person who can hold a live token, even when the new config
  // removes its last members declaration. That last rotation drops the function.
  const current = `select distinct coalesce(r.live_rev, 0) || ':' || h.person from (${input.holders}) h left join ${revisions} r on r.id = h.person`
  const commands = [
    drop,
    `create or replace function ${grants}() returns setof text language sql stable as ${literal(current)}`,
    `create function ${changed} returns trigger language plpgsql security definer as ${literal(body)}`,
    `revoke execute on function ${changed} from public`,
    keepSearchPath,
    ...triggers(input),
    `create function ${partitions} returns void language plpgsql as ${literal(coverPartitions(input))}`,
    `select ${partitions}`,
  ]
  return [...commands, `comment on function ${changed} is '${statementsDigest(commands.join(';'))}'`].join(';\n') + ';'
}

export const liveMembers: ResourceReplaceable = {
  name: 'live_members',
  title: 'The triggers that end live tokens on membership removal',
  version: 1,
  compatibleFrom: 1,
  keptWhileOthers: false,
  sql: (names, input) => write(names, input as Input),
  drop: () => `${drop};`,
}

export const readLiveMembers = async (db: Db, input: ModuleInput) => {
  const given = input.resources.live_members?.sessions
  const tables = ((given?.input as Input | undefined)?.watches ?? []).map(({ table }) => table)
  const { rows } = await sql<{ comment: string; enabled: number; tables: number; grants: boolean }>`select obj_description(p.oid, 'pg_proc') as comment,
    (select count(*)::int from pg_trigger where tgfoid = p.oid and tgenabled in ('O', 'A')) as enabled,
    (select count(*)::int from unnest(${tables}::text[]) watched(root)
      left join lateral pg_partition_tree(to_regclass(watched.root)) on true) as tables,
    to_regprocedure('relay.live_member_grants()') is not null and to_regprocedure(${partitions}) is not null as grants
    from pg_proc p where p.oid = to_regprocedure('relay.live_members_changed()')`.execute(db)
  const state = rows[0]
  if (!state) return
  if (!given) return { sessions: { table: { name: 'session' }, version: liveMembers.version, digest: '' } }
  const entry = resourceEntry(liveMembers, input.names, given)
  const current = state.grants && state.enabled === state.tables * Object.keys(events).length &&
    write(input.names, given.input as Input).endsWith(`is '${state.comment}';`)
  return { sessions: current ? entry : { ...entry, digest: '' } }
}
