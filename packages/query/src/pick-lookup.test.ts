import { describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import { checkFilter, f, parseFilter, resource, type ResourceModel } from '@protobase/schema'
import { lookupLink } from '@protobase/schema/internal'
import { compiled, db } from '../../../test-support/compile-sql'
import { columnRef } from './columns'
import { lookupRead } from './linked-read'
import { buildListQuery } from './list-query'
import { withLookupRead, type PickFilter } from './lookup-read'
import { buildRelatedRows } from './related-rows'
import { effectiveSort } from './sort'

// Each step of a plan shows the step it waits for: a blocking link, one to a step of the same plan first, then the
// earliest linked. The links are read in the caller's tenant.
const steps = resource('steps').table('steps').fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()
const links = resource('step_links').table('step_links')
  .fields({ id: f.integer(), tenant_id: f.integer(), step_id: f.relation('steps'), blocked_by_id: f.relation('steps').columns(['blocked_by']), kind: f.text(), linked_at: f.timestamp().optional() })
  .primaryKey((r) => r.id).tenant((r) => r.tenant_id).toModel()
const planSteps = resource('plan_steps').table('plan_steps')
  .fields({
    plan_id: f.integer().filterable().sortable(),
    step_id: f.relation('steps'),
    position: f.integer().sortable(),
    first_blocker: f.relation('steps').lookup({ from: 'step_links', via: 'step_id', through: 'step_id', field: 'blocked_by_id', filter: "kind = 'blocks'", sort: ['linked_at asc'] }),
  })
  .primaryKey((r) => [r.plan_id, r.step_id]).toModel()

const trusted = (model: ResourceModel): ResourceModel => ({ ...model, fields: Object.fromEntries(Object.entries(model.fields).map(([name, field]) => [name, { ...field, filterable: true, sortable: true }])) })
const filter = (model: ResourceModel, text: string) => {
  const checked = checkFilter(trusted(model), parseFilter(text, { rowFields: true }).ast!, { row: planSteps })
  if (!checked.ok) throw new Error(checked.errors[0]!.message)
  return checked.filter
}

const field = planSteps.lookups!.first_blocker!
const link = lookupLink(planSteps, field, (name) => ({ step_links: links, steps } as Record<string, ResourceModel>)[name])!
// Prefer a blocker among the steps of the same plan, as `related(blocked_by_id, plan_steps.step_id, (plan_id = {{plan_id}}))` reads
const samePlan: PickFilter = {
  parents: [{ field: link.value, parent: { model: planSteps, key: planSteps.fields.step_id!, scope: {} }, related: { model: planSteps, filter: filter(planSteps, 'plan_id = {{plan_id}}') } }],
}
const read = lookupRead({
  model: links, scope: { tenantValue: 7 }, value: link.value, match: link.match, link: link.link,
  pick: { filter: { filter: filter(links, "kind = 'blocks'"), parents: [] }, prefer: [samePlan], sort: effectiveSort(trusted(links), [['linked_at', 'asc']]), rows: [planSteps.fields.plan_id!] },
})
const model: ResourceModel = { ...planSteps, fields: { ...planSteps.fields, first_blocker: withLookupRead(field, read) } }

const picked = 'select distinct on ("__pb_rows"."step_id", "__pb_rows"."plan_id") "__pb_rows"."step_id", "__pb_rows"."plan_id", "t"."blocked_by" as "__pb_picked"'
  + ' from (ROWS) as "__pb_rows" join "step_links" as "t" on "t"."step_id" = "__pb_rows"."step_id"'
  + ' where "t"."tenant_id" = $1 and "t"."kind" = $2'
  + ' order by "__pb_rows"."step_id", "__pb_rows"."plan_id", ("t"."blocked_by" in (select "t"."step_id" from "plan_steps" as "t" where "t"."plan_id" = "__pb_rows"."plan_id")) is true desc, "t"."linked_at" asc nulls last, "t"."id" asc'

describe('a lookup that picks one of many records', () => {
  it("is one grouped query for a record's read", () => {
    const { sql: text, parameters } = compiled(sql`${columnRef(model.fields.first_blocker!)}`)
    expect(text).toBe(`(select "p"."__pb_picked" from (${picked.replace('ROWS', 'select "t"."step_id" as "step_id", "t"."plan_id" as "plan_id"')}) as p)`)
    expect(parameters).toEqual([7, 'blocks'])
  })

  it("is one grouped query over a list's page, joined to it in the page's order", async () => {
    const plan = await buildListQuery(db, model, { columns: ['step_id', 'first_blocker'], sort: [['position', 'asc']], limit: 50 })
    const { sql: text, parameters } = plan.query.compile()
    const page = 'select "t"."step_id" as "step_id", "t"."position"::text as "__pb_key0", "t"."plan_id"::text as "__pb_key1", "t"."step_id"::text as "__pb_key2"'
      + ' from "plan_steps" as "t" order by "t"."position" asc, "t"."plan_id" asc, "t"."step_id" asc limit $1'
    const rows = 'select distinct "__pb_page"."__pb_row_step_id" as "step_id", "__pb_page"."__pb_row_plan_id" as "plan_id" from "__pb_page"'
    expect(text).toBe(
      `with "__pb_page" as (${page.replace(' from', ', "t"."position" as "__pb_sort0", "t"."plan_id" as "__pb_sort1", "t"."step_id" as "__pb_sort2", "t"."step_id" as "__pb_row_step_id", "t"."plan_id" as "__pb_row_plan_id" from')})`
      + ` select "__pb_page".*, "__pb_pick0"."__pb_picked" as "first_blocker" from "__pb_page"`
      + ` left join (${picked.replace('ROWS', rows).replace('$1', '$2').replace('$2 order', '$3 order')}) as "__pb_pick0"`
      + ' on "__pb_pick0"."step_id" = "__pb_page"."__pb_row_step_id" and "__pb_pick0"."plan_id" is not distinct from "__pb_page"."__pb_row_plan_id"'
      + ' order by "__pb_page"."__pb_sort0" asc, "__pb_page"."__pb_sort1" asc, "__pb_page"."__pb_sort2" asc',
    )
    expect(parameters).toEqual([51, 7, 'blocks'])
  })

  it('is read after the rows of each value, in their order', () => {
    const { sql: text } = buildRelatedRows(db, model, { field: 'plan_id', values: [1], columns: ['first_blocker'], limit: 10 }).compile()
    expect(text).toMatch(/^with "__pb_page" as \(select "r"\.\* from \(select distinct "t"\."plan_id" as "__pb_owner" from "plan_steps" as "t" where "t"\."plan_id" in \(\$1\)\) as "k" inner join lateral \(select "t"\."plan_id" as "plan_id", "t"\."step_id" as "__pb_row_step_id", "t"\."plan_id" as "__pb_row_plan_id", row_number\(\)/)
    expect(text).toMatch(/ order by "__pb_page"\."plan_id", "__pb_page"\."__pb_rank"$/)
  })

  it('is read per value of its own, ordered by the value it picked', () => {
    const { sql: text } = buildRelatedRows(db, model, { field: 'first_blocker', columns: ['step_id'], limit: 10 }).compile()
    expect(text).toMatch(/ select "__pb_page"\.\*, "__pb_pick0"\."__pb_picked" as "first_blocker" from "__pb_page" /)
    expect(text).toMatch(/ order by "first_blocker", "__pb_page"\."__pb_rank"$/)
  })

  it('names its value apart from a field it groups by, even one named v', () => {
    const v = { ...planSteps.fields.plan_id!, name: 'v' }
    const byV = lookupRead({ model: links, scope: { tenantValue: 7 }, value: link.value, match: link.match, link: link.link, pick: { filter: { parents: [] }, prefer: [], sort: [], rows: [v] } })
    const { sql: text } = compiled(sql`${columnRef(withLookupRead(field, byV))}`)
    expect(text).toMatch(/^\(select "p"\."__pb_picked" from \(select distinct on \("__pb_rows"\."step_id", "__pb_rows"\."v"\) "__pb_rows"\."step_id", "__pb_rows"\."v", "t"\."blocked_by" as "__pb_picked" from \(select "t"\."step_id" as "step_id", "t"\."plan_id" as "v"\)/)
  })
})
