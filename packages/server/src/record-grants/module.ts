import { sql } from 'kysely'
import { keyTypes, type ResourceModel } from '@protobase/schema'
import { tableId } from '../better-auth/names/identifiers'
import { generatedName } from '../better-auth/names/identifier-length'
import { revocationRoutine } from '../better-auth/revocations/revocation-names'
import type { StoreNames } from '../better-auth/store/store-names'
import { dropTriggerSql, quoteIdent, tableSql } from '../changes/capture-sql'
import { statementsDigest } from '../schema-modules/resource-difference'
import { latestModel } from '../schema-modules/module-difference'
import type { ModuleInput, ModuleNames, SchemaModule } from '../schema-modules/schema-module'
import { ancestry } from './path'

export const grantInput = (models: readonly ResourceModel[], store?: StoreNames): ModuleInput => {
  if (!store?.names.tables.member) throw new Error('recordGrants requires auth.organizations enabled. A grant belongs to an organization membership.')
  const member = store.names.table('member')
  const revocations = store.names.table('token_revocation')
  const revoke = tableId(revocations.schema, revocationRoutine(revocations.name, 'revoke'))
  const find = (name: string) => models.find((model) => model.name === name)
  const paths = models.filter((model) => model.recordGrants).map((leaf) => ancestry(leaf, find))
  const cleanup = Object.fromEntries(paths.flatMap((path) => path.map((model) => {
    const types = keyTypes(model, find)
    const columns = model.primaryKey.map((name) => model.fields[name]!.column)
    const keys = columns.map((column, i) => `old.${quoteIdent(column)}${types[i] === 'bigint' ? '::text' : ''}`)
    const soft = model.softDelete && quoteIdent(model.fields[model.softDelete]!.column)
    const tenant = model.tenant && quoteIdent(model.fields[model.tenant]!.column)
    const parent = model.recordGrants?.parent
    const link = parent ? model.fields[parent]!.relation!.columns : []
    const input = { name: model.name, table: tableSql(model), keyType: types.join(','), columns, keys, soft, tenant, link, groupOnly: !model.recordGrants?.actions.length }
    return [model.name, { table: model.table, input }]
  })))
  return {
    names: { member: String(member), schema: member.schema ?? '', user: String(member.columns.user_id), id: store.uuidIds ? 'uuid' : 'text', revoke: String(revoke) },
    resources: { cleanup },
  }
}

const tables = ({ member, id }: ModuleNames) => `create schema if not exists record_access;
create table record_access.grants (
  membership_id ${id} not null references ${member} (id) on delete cascade,
  "right" jsonb not null,
  delegable boolean not null,
  primary key (membership_id, "right")
);
create index grants_elements on record_access.grants using gin ("right" jsonb_path_ops);
create index grants_any_root on record_access.grants (membership_id, "right") where "right" -> 1 = '"*"'::jsonb;
create table record_access.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  actor text,
  operation text not null,
  membership_id ${id} not null,
  "right" jsonb not null,
  delegable boolean not null
);`

const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

// The transition table also covers grants lost to cascades or record cleanup. Deleting the member itself
// already revokes that user's tokens through the auth store.
const changed = ({ member, schema, user, revoke }: ModuleNames) => `create or replace function record_access.changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as ${literal(`
begin
  -- FOR SHARE needs UPDATE on a column. Never let a grant change without the revoke and grant audit entries.
  if tg_op = 'UPDATE' then raise exception 'Revoke the record grant and grant it again'; end if;
  insert into record_access.audit (actor, operation, membership_id, "right", delegable)
    select nullif(current_setting('record_access.actor', true), ''), tg_op, membership_id, "right", delegable from changed;
  perform ${revoke}(array_agg(u), array_agg(null::text)) from (
    select distinct m.${user}::text as u from changed c join ${member} m on m.id = c.membership_id
  ) affected having count(*) > 0;
  return null;
end
`)};
revoke execute on function record_access.changed() from public;
${schema ? '' : `-- An unqualified auth store also uses unqualified names in its revocation routine. Pin its schema at migration time.
do ${literal(`
begin
  execute format('alter function record_access.changed() set search_path = pg_catalog, %I, pg_temp',
    (select n.nspname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = ${literal(member!)}::regclass));
end
`)};
`}create or replace trigger immutable before update on record_access.grants for each statement execute function record_access.changed();
create or replace trigger granted after insert on record_access.grants referencing new table as changed for each statement execute function record_access.changed();
create or replace trigger revoked after delete on record_access.grants referencing old table as changed for each statement execute function record_access.changed();`

type Cleanup = { name: string; table: string; keyType: string; columns: string[]; groupOnly: boolean; keys: string[]; link: string[]; soft?: string; tenant?: string }

// A filterable field alone says nothing about the database's indexes. Check the actual leading columns.
const checkIndex = (table: string, columns: string[], unique = false) => columns.length ? `do ${literal(`
begin
  if not exists (
    select from pg_index i join pg_class c on c.oid = i.indexrelid join pg_am am on am.oid = c.relam
    where i.indrelid = ${literal(table)}::regclass and i.indisvalid and i.indpred is null and am.amname = 'btree'
    and ${unique ? 'i.indisunique and i.indnkeyatts =' : 'i.indnkeyatts >='} ${columns.length} and array(
      select a.attname::text from unnest(i.indkey) with ordinality as k(num, pos)
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num
      where k.pos <= ${columns.length} order by k.pos
    ) @> array[${columns.map(literal).join(', ')}]
  ) then raise exception 'recordGrants needs a ${unique ? 'unique' : 'B-tree'} index on % (%)', ${literal(table)}, ${literal(columns.join(', '))};
  end if;
end
`)};
` : ''

// A parent declaration can change while grants at the former depth still exist.
// Check only resource positions, since a text key can equal a resource name.
const namesResource = (resource: string, keyCheck?: string) =>
  `exists (select from generate_series(0, jsonb_array_length("right") - 3, 2) i
        where "right" ->> i = ${resource}${keyCheck ? ' and ' + keyCheck : ''})`

const namedKey = `"right" -> (i + 1) <> '"*"'::jsonb`

const cleanupNames = (name: string) => ['forget_', 'move_', 'clear_'].map((prefix) => generatedName(prefix + name))

const cleanupTriggers = (input: Cleanup) => {
  const { name, table, keys, soft, tenant } = input
  const fn = quoteIdent(generatedName('forget_' + name))
  const changed = [...keys, ...(tenant ? ['old.' + tenant] : [])].map((key) => `${key} is distinct from new.${key.slice(4)}`).join(' or ')
  const removed = soft ? `old.${soft} is null and new.${soft} is not null` : 'false'
  const triggers = `create or replace trigger ${fn} after delete on ${table}
  for each row execute function record_access.${fn}(${literal(name)});
create or replace trigger ${quoteIdent(generatedName('move_' + name))} after update on ${table}
  for each row when (${changed} or (${removed})) execute function record_access.${fn}(${literal(name)});
create or replace trigger ${quoteIdent(generatedName('clear_' + name))} after truncate on ${table}
  for each statement execute function record_access.${fn}(${literal(name)});`
  const routine = `${literal('record_access.' + fn + '()')}::regprocedure`
  const typeChanged = `obj_description(${routine}, 'pg_proc') is distinct from ${literal(input.keyType)}`
  return { fn, changed, triggers, routine, typeChanged }
}

// Keep cleanup through the app SQL, including on a renamed table or an existing destination.
// Only a type change needs the UPDATE trigger's column dependency released for ALTER COLUMN TYPE.
const beforeChange = (previous: string, input: Cleanup) => {
  const { typeChanged, triggers } = cleanupTriggers(input)
  return `do ${literal(`
begin
  if ${typeChanged} then
    ${dropTriggerSql(generatedName('move_' + input.name), previous)};${previous === input.table ? '' : `
  elsif to_regclass(${literal(input.table)}) is not null then
    ${triggers}`}
  end if;
end
`)};`
}

const cleanupSql = (input: Cleanup) => {
  const { name, table, keys } = input
  const { fn, changed, triggers, routine, typeChanged } = cleanupTriggers(input)
  const value = keys.length === 1 ? `to_jsonb(${keys[0]})` : `jsonb_build_array(${keys.join(', ')})`
  // A former grant target can still be needed to group descendants.
  const retire = input.groupOnly ? `delete from record_access.grants where "right" ->> -3 = ${literal(name)};\n` : ''
  return `${retire}${checkIndex(table, input.columns, true)}${checkIndex(table, input.link)}create or replace function record_access.${fn}() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as ${literal(`
declare
  k jsonb;
begin
  if tg_op = 'TRUNCATE' then
    delete from record_access.grants where "right" @> jsonb_build_array(tg_argv[0])
      and ${namesResource('tg_argv[0]', namedKey)};
    return null;
  end if;
  k := ${value};
  if k <> '"*"'::jsonb then
    delete from record_access.grants where "right" @> jsonb_build_array(k)
      and ${namesResource('tg_argv[0]', '"right" -> (i + 1) = k')}
      and (tg_op = 'DELETE' or ${changed} or "right" ->> -3 = tg_argv[0]);
  end if;
  return null;
end
`)};
revoke execute on function record_access.${fn}() from public;
-- A rename carries its triggers. A new table created during the app SQL has no cleanup history.
do ${literal(`
declare
  previous record;
begin
  for previous in select tgname, tgrelid::regclass as relation from pg_trigger
    where tgfoid = ${routine} and tgparentid = 0 and tgrelid <> ${literal(table)}::regclass
      and tgname in (${cleanupNames(name).map(literal).join(', ')})
  loop
    execute format('drop trigger %I on %s', previous.tgname, previous.relation);
  end loop;
  if ${typeChanged} or not exists (select from pg_trigger where tgfoid = ${routine}
      and tgrelid = ${literal(table)}::regclass and tgname = ${literal(generatedName('move_' + name))}) then
    delete from record_access.grants where "right" @> jsonb_build_array(${literal(name)}::text)
      and ${namesResource(literal(name), namedKey)};
  end if;
end
`)};
comment on function record_access.${fn}() is ${literal(input.keyType)};
${triggers}
comment on trigger ${fn} on ${table} is '${statementsDigest(JSON.stringify(input))}';`
}

export const grantModule: SchemaModule = {
  label: 'record grants',
  title: 'Rights on individual records',
  steps: [{ step: 1, name: 'grants', title: 'Membership grants and their audit', additive: true, sql: tables }],
  replaceables: [{ name: 'changed', title: 'Audit and invalidate changed rights', version: 1, compatibleFrom: 1, sql: changed }],
  resourceReplaceables: [{
    name: 'cleanup', title: 'Remove grants naming deleted keys', version: 1, compatibleFrom: 1, keptWhileOthers: false,
    sql: (_, input) => cleanupSql(input as Cleanup),
    replace: (_, table, _column, next) => beforeChange(tableSql({ table }), next.input as Cleanup),
    drop: (_, table, _column, name, moving) => {
      if (moving) return beforeChange(tableSql({ table }), moving.input as Cleanup)
      const drops = cleanupNames(name).map((trigger) => dropTriggerSql(trigger, tableSql({ table })) + ';')
      drops.push(`delete from record_access.grants where "right" @> jsonb_build_array(${literal(name)}::text)
  and ${namesResource(literal(name))};`)
      return drops.join('\n')
    },
  }],
  read: async (db, input) => {
    const { rows } = await sql<{ found: boolean }>`select to_regclass('record_access.grants') is not null as found`.execute(db)
    if (!rows[0]!.found) return
    const model = latestModel(grantModule, input)
    const { rows: triggers } = await sql<{ name: string; digest: string | null }>`select tgname as name, obj_description(t.oid, 'pg_trigger') as digest
      from pg_trigger t join pg_proc p on t.tgfoid = p.oid where p.prosecdef and p.pronamespace = 'record_access'::regnamespace and t.tgenabled in ('O', 'A')`.execute(db)
    const active = new Map(triggers.map((trigger) => [trigger.name, trigger.digest]))
    if (!['granted', 'revoked', 'immutable'].every((name) => active.has(name))) model.replaceables = {}
    for (const name of Object.keys(model.resources?.cleanup ?? {})) {
      const expected = statementsDigest(JSON.stringify(input.resources.cleanup![name]!.input))
      if (active.get(generatedName('forget_' + name)) !== expected || !['move_', 'clear_'].every((prefix) => active.has(generatedName(prefix + name)))) delete model.resources!.cleanup![name]
    }
    return model
  },
}
