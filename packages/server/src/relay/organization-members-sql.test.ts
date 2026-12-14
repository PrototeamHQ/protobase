import { describe, expect, it } from 'vitest'
import { dropMemberTableSql, memberTableSql } from './organization-members-sql'

describe('memberTableSql', () => {
  const statements = memberTableSql({ table: '"auth"."member"', organization: 'organization_id', user: 'person_id' }).join(';\n')

  it("queues the jobs of a statement from a trigger for each event, as a trigger with transition tables takes one, in the relay's ordered sends", () => {
    expect(statements).toContain('create trigger relay_member_added after insert on "auth"."member" referencing new table as added for each statement')
    expect(statements).toContain('create trigger relay_member_moved after update on "auth"."member" referencing old table as removed new table as added for each statement')
    expect(statements).toContain('create trigger relay_member_removed after delete on "auth"."member" referencing old table as removed for each statement')
    expect(statements).toContain("perform jobs.enqueue('relay.send', jsonb_build_object('members', moved), group_key => 'relay')")
  })

  it("queues a statement's distinct pairs in order, 1,000 to a job, so one that moves many queues small jobs", () => {
    expect(statements).toContain('(row_number() over (order by q.organization, q."user") - 1) / 1000 as part from (select distinct d.organization, d."user" from')
    expect(statements).toContain('group by p.part order by p.part loop')
  })

  it("names the columns the function reads in its comment, so the migration writes it again when they change", () => {
    expect(statements).toContain("comment on function relay.organization_members_changed() is 'Protobase relay organization members 4: organization_id, person_id'")
  })

  it('reads the columns under the names the store gives them, and an update only by the pairs it changes', () => {
    expect(statements).toContain('select "organization_id"::text as organization, "person_id"::text as "user" from added except select "organization_id"::text as organization, "person_id"::text as "user" from removed')
  })

  it('records who a delete, or an update, takes out of an organization as a departure still to settle', () => {
    expect(statements).toContain('create table if not exists relay.departures')
    expect(statements).toContain(
      'insert into relay.departures (organization, "user") select distinct p.organization, p."user" from (select "organization_id"::text as organization, "person_id"::text as "user" from removed except select "organization_id"::text as organization, "person_id"::text as "user" from added) as p on conflict (organization, "user") do update set settled_through = null, generation = excluded.generation',
    )
  })

  it('drops the triggers before the function, then the departures', () => {
    expect(dropMemberTableSql('"auth"."member"').slice(-2)).toEqual(['drop function if exists relay.organization_members_changed()', 'drop table if exists relay.departures'])
  })
})
