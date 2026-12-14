import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'
import { relaySchema } from './sessions-sql'

/**
 * The job an earlier version's trigger queued for a change of who is in an organization, which moves them in or out of
 * its organization-wide channels; the trigger now queues `relay.send` itself.
 */
export const organizationMembersJob = 'relay.organization-members'

/** The relay's ordered commands, and their one group: what the trigger queues, so a move goes before later notices. */
export const relaySendJob = 'relay.send'
export const relaySendGroup = 'relay'

/** The most people one `relay.send` job of the trigger's moves, so a statement that moves many queues jobs well under the payload limit. */
export const membersPerSend = 1000

/** Bumped whenever the objects below change, so the next migration writes them again. */
export const organizationMembersVersion = 4

/**
 * Who left an organization while the relay may still have them on its channels: the trigger adds each person a
 * statement takes out, their move marks them `settled_through` the outbox's last id once the relay took it, and a
 * dispatch drops them once it dispatched every change up to it. Until then a dispatch counts them among the people a
 * record that reached the organization reached, so its move off the organization takes them out too.
 */
export const departuresTable = `${relaySchema}.departures`

/** The auth store's member table by the SQL names the trigger reads: the table as SQL names it, and its columns. */
export type MemberTable = { table: string; organization: string; user: string }

/** The triggers on the member table: one each for inserts, updates and deletes, as a trigger with transition tables takes one event. */
export const memberTriggers = { insert: 'relay_member_added', update: 'relay_member_moved', delete: 'relay_member_removed' } as const

const functionName = `${relaySchema}.organization_members_changed()`

/**
 * The function's comment: its version and the member table's columns its body reads, so a function written for other
 * column names reads as one to write again.
 */
export const memberFunctionComment = ({ organization, user }: Pick<MemberTable, 'organization' | 'user'>) => `Protobase relay organization members ${organizationMembersVersion}: ${organization}, ${user}`

const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

/**
 * The function and triggers that queue `relay.send` jobs for each statement that changes who is in an organization, in
 * its transaction, with each `{ organization, user }` it puts in or takes out, `membersPerSend` to a job, whatever wrote
 * it: an invitation accepted, a member removed, an organization or user deleted, or SQL. An update queues only the pairs
 * it changes, so a new role queues nothing. The jobs run in the relay's one ordered group, so the move reaches the relay
 * before any notice a later transaction queues: someone who left hears none of them. Each reads who is a member as it
 * stands then, so a pair names only whom to look at again.
 */
export const memberTableSql = (member: MemberTable) => {
  const { table, organization, user } = member
  const pairs = (from: string) => `select ${quoteIdent(organization)}::text as organization, ${quoteIdent(user)}::text as "user" from ${from}`
  // One job for each `membersPerSend` distinct pairs, in order, so a statement that moves many queues small jobs.
  const queue = (from: string) => `for moved in select jsonb_agg(jsonb_build_object('organization', p.organization, 'user', p."user") order by p.organization, p."user")
    from (select q.organization, q."user", (row_number() over (order by q.organization, q."user") - 1) / ${membersPerSend} as part from (select distinct d.organization, d."user" from (${from}) as d) as q) as p
    group by p.part order by p.part loop
    perform ${jobsSchema}.enqueue('${relaySendJob}', jsonb_build_object('members', moved), group_key => '${relaySendGroup}');
  end loop`
  const depart = (from: string) =>
    `insert into ${departuresTable} (organization, "user") select distinct p.organization, p."user" from (${from}) as p on conflict (organization, "user") do update set settled_through = null, generation = excluded.generation`
  return [
    `create schema if not exists ${relaySchema}`,
    `create table if not exists ${departuresTable} (organization text not null, "user" text not null, generation bigserial, settled_through bigint, primary key (organization, "user"))`,
    `create or replace function ${functionName} returns trigger
language plpgsql as $$
declare
  moved jsonb;
begin
  if tg_op = 'INSERT' then
    ${queue(pairs('added'))};
  elsif tg_op = 'DELETE' then
    ${queue(pairs('removed'))};
    ${depart(pairs('removed'))};
  else
    ${queue(`(${pairs('added')} except ${pairs('removed')}) union (${pairs('removed')} except ${pairs('added')})`)};
    ${depart(`${pairs('removed')} except ${pairs('added')}`)};
  end if;
  return null;
end
$$`,
    `comment on function ${functionName} is ${literal(memberFunctionComment(member))}`,
    ...Object.values(memberTriggers).map((name) => `drop trigger if exists ${name} on ${table}`),
    `create trigger ${memberTriggers.insert} after insert on ${table} referencing new table as added for each statement execute function ${functionName}`,
    `create trigger ${memberTriggers.update} after update on ${table} referencing old table as removed new table as added for each statement execute function ${functionName}`,
    `create trigger ${memberTriggers.delete} after delete on ${table} referencing old table as removed for each statement execute function ${functionName}`,
  ]
}

/** Drops the triggers from the member table, then the function once no trigger calls it, and the departures. */
export const dropMemberTableSql = (table: string) => [
  ...Object.values(memberTriggers).map((name) => `drop trigger if exists ${name} on ${table}`),
  `drop function if exists ${functionName}`,
  `drop table if exists ${departuresTable}`,
]

/**
 * The tables the triggers stand on, by schema and name, each with whether all three are there and fire (`complete`),
 * and the comment of the function they call, which `memberFunctionComment` writes. Only reads the catalogue.
 */
export const memberTriggersFound = async (db: Db) =>
  (
    await sql<{ schema: string; name: string; table: string; complete: boolean; comment: string | null }>`select n.nspname as schema, c.relname as name, c.oid::regclass::text as "table",
        count(distinct t.tgname) = ${Object.keys(memberTriggers).length} and bool_and(t.tgenabled in ('O', 'A')) as complete,
        max(obj_description(p.oid, 'pg_proc')) as comment
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
      join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where pn.nspname = ${relaySchema} and p.proname = 'organization_members_changed' and t.tgname = any(${Object.values(memberTriggers)}::text[])
      group by n.nspname, c.relname, c.oid`.execute(db)
  ).rows
