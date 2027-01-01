import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, type AccessContext } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { signTestToken, testAuthenticator } from '../../../test-support/server'

// Each step of a plan shows the step it waits for first among the steps that block it: one of the same plan first,
// then an open one, then the earliest linked, the link's key breaking ties. A guest does not read the links.

const isGuest = (ctx: AccessContext) => (ctx.user!.roles as string[]).includes('guest')

const steps = resource('steps')
  .table('steps')
  .fields({ id: f.integer().filterable().sortable(), title: f.text(), state: f.enum(['open', 'done']) })
  .primaryKey((r) => r.id)

const stepLinks = resource('step_links')
  .table('step_links')
  .fields({
    id: f.integer().filterable().sortable(),
    step_id: f.relation('steps').filterable(),
    blocked_by_id: f.relation('steps'),
    kind: f.text(),
    linked_at: f.timestamp().optional(),
    blocked_by_state: f.enum(['open', 'done']).lookup({ via: 'blocked_by_id', field: 'state' }),
  })
  .primaryKey((r) => r.id)
  .access({ read: (ctx) => !isGuest(ctx) })

const planSteps = resource('plan_steps')
  .table('plan_steps')
  .fields({
    plan_id: f.integer().filterable().sortable(),
    step_id: f.relation('steps').filterable(),
    position: f.integer().sortable(),
    first_blocker: f.relation('steps').lookup({
      from: 'step_links',
      via: 'step_id',
      through: 'step_id',
      field: 'blocked_by_id',
      filter: "kind = 'blocks'",
      prefer: ['related(blocked_by_id, plan_steps.step_id, (plan_id = {{plan_id}}))', "blocked_by_state != 'done'"],
      sort: ['linked_at asc'],
    }),
  })
  .primaryKey((r) => [r.plan_id, r.step_id])

// The same plan steps with the plan's field named `v`, which the pick reads as `{{v}}`
const planRows = resource('plan_rows')
  .table('plan_steps')
  .fields({
    v: f.integer().column('plan_id').filterable().sortable(),
    step_id: f.relation('steps').filterable(),
    position: f.integer().sortable(),
    first_blocker: f.relation('steps').lookup({
      from: 'step_links',
      via: 'step_id',
      through: 'step_id',
      field: 'blocked_by_id',
      filter: "kind = 'blocks'",
      prefer: ['related(blocked_by_id, plan_steps.step_id, (plan_id = {{v}}))', "blocked_by_state != 'done'"],
      sort: ['linked_at asc'],
    }),
  })
  .primaryKey((r) => [r.v, r.step_id])

let database: PostgresDatabase
let app: Awaited<ReturnType<typeof createAdmin>>
const ready = await postgresTemplateReady('empty')
beforeAll(async () => {
  if (!ready) return
  database = await openPostgresDatabase('empty')
  await database.exec(`
    create table steps (id integer primary key, title text not null, state text not null);
    create table step_links (id integer primary key, step_id integer not null references steps, blocked_by_id integer not null references steps, kind text not null, linked_at timestamptz);
    create index on step_links (step_id);
    create table plan_steps (plan_id integer not null, step_id integer not null references steps, position integer not null, primary key (plan_id, step_id));
    create index on plan_steps (plan_id, position);
    create index on plan_steps (step_id);
    insert into steps values (1, 'One', 'open'), (2, 'Two', 'open'), (3, 'Three', 'open'), (4, 'Four', 'done'),
      (5, 'Five', 'open'), (6, 'Six', 'open'), (7, 'Seven', 'done'), (8, 'Eight', 'open');
    insert into plan_steps values (1, 1, 1), (1, 2, 2), (1, 3, 3), (1, 4, 4), (2, 3, 1), (2, 5, 2);
    insert into step_links values
      (10, 1, 7, 'blocks', '2026-01-01'), (11, 1, 6, 'blocks', '2026-01-02'),
      (12, 2, 5, 'blocks', '2026-01-01'), (13, 2, 1, 'blocks', '2026-01-02'),
      (14, 3, 6, 'blocks', '2026-01-01'), (15, 3, 5, 'blocks', '2026-01-02'), (16, 3, 4, 'blocks', '2026-01-03'),
      (17, 4, 6, 'relates', '2026-01-01'),
      (21, 5, 6, 'blocks', null), (20, 5, 8, 'blocks', null);
  `)
  app = await createAdmin({ resources: [steps, stepLinks, planSteps, planRows], db: database.db, authenticate: testAuthenticator })
})
afterAll(async () => { await database?.close() })

const as = (role: string) => ({ authorization: `Bearer ${signTestToken({ sub: 'u1', roles: [role] })}` })
const get = (path: string, role = 'member') => app.request(`/api/v1${path}`, { headers: as(role) })
const list = async (path: string, role = 'member') => {
  const response = await get(path, role)
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()) as { items: Record<string, unknown>[]; labels?: Record<string, Record<string, string>> }
}
const blockers = async (plan: number, role = 'member') =>
  (await list(`/plan_steps?filter=plan_id = ${plan}&order_by=position&fields=step_id,first_blocker`, role)).items.map((item) => [item.step_id, item.first_blocker])

describe.skipIf(!ready)('a lookup that picks one of many records', () => {
  it('picks a blocker of the same plan, then an open one, then the earliest linked, in the order of the rows', async () => {
    // Step 1: neither of its blockers is in the plan, so the open one; step 2: the one in the plan, linked later;
    // step 3: the one in the plan though done; step 4 is only related; step 5: no times, so the lower link key
    expect(await blockers(1)).toEqual([[1, 6], [2, 1], [3, 4], [4, null]])
    expect(await blockers(2)).toEqual([[3, 5], [5, 8]])
  })

  it('is the same on a record read, and names the record it points at', async () => {
    expect((await (await get('/plan_steps/2,3')).json()).first_blocker).toBe(5)
    const named = await list('/plan_steps?filter=plan_id = 1&order_by=position&fields=step_id,first_blocker&labels=first_blocker.title')
    expect(named.labels?.first_blocker).toEqual({ 1: 'One', 4: 'Four', 6: 'Six' })
  })

  it('reads a field named v of the rows it picks for', async () => {
    const items = (await list('/plan_rows?filter=v = 1&order_by=position&fields=step_id,first_blocker')).items
    expect(items.map((item) => [item.step_id, item.first_blocker])).toEqual([[1, 6], [2, 1], [3, 4], [4, null]])
  })

  it('is not there for a caller who does not read the records it picks from', async () => {
    expect((await list('/plan_steps?filter=plan_id = 1&order_by=position')).items[0]).toMatchObject({ step_id: 1, first_blocker: 6 })
    expect((await list('/plan_steps?filter=plan_id = 1&order_by=position', 'guest')).items[0]).not.toHaveProperty('first_blocker')
  })
})
