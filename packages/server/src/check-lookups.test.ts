import { describe, expect, it } from 'vitest'
import { f, resource, type AnyField } from '@protobase/schema'
import { checkLookups } from './check-lookups'
import { buildRegistry } from './registry'

const customers = resource('customers').table('customers')
  .fields({ id: f.integer(), name: f.text().filterable(), tier: f.enum(['gold', 'silver']), secret: f.text().sensitive() })
  .primaryKey((r) => r.id)
const pairs = resource('pairs').table('pairs').fields({ a: f.integer(), b: f.integer(), name: f.text() }).primaryKey((r) => [r.a, r.b])
const orders = (target: string, shown: AnyField) =>
  resource('orders').table('orders').fields({ id: f.integer(), customer_id: f.relation(target), shown }).primaryKey((r) => r.id)
const runtimes = (target: string) => resource('runtimes').table('runtimes').fields({ id: f.integer(), app_id: f.relation(target), release: f.text() }).primaryKey((r) => r.id)
const apps = resource('apps').table('apps').fields({ id: f.integer(), release: f.text().lookup({ from: 'runtimes', via: 'app_id', field: 'release' }) }).primaryKey((r) => r.id)

const check = (...resources: Parameters<typeof buildRegistry>[0]) => () => checkLookups(buildRegistry(resources))

describe('checkLookups', () => {
  it("takes a lookup of the linked field's type, filtered as that field is", () => {
    expect(check(customers, orders('customers', f.text().lookup({ via: 'customer_id', field: 'name' }).filterable()))).not.toThrow()
    expect(check(customers, orders('customers', f.enum(['gold', 'silver']).lookup({ via: 'customer_id', field: 'tier' })))).not.toThrow()
    expect(check(apps, runtimes('apps'))).not.toThrow()
  })

  it('names a linked resource or field the app does not have', () => {
    expect(check(customers, orders('gone', f.text().lookup({ via: 'customer_id', field: 'name' })))).toThrow('orders lookup field "shown" goes through "customer_id" to "gone", which the app does not have')
    expect(check(customers, orders('customers', f.text().lookup({ via: 'customer_id', field: 'nope' })))).toThrow('shows "nope", which is not a field of customers')
    expect(check(pairs, orders('pairs', f.text().lookup({ via: 'customer_id', field: 'name' })))).toThrow('whose key has 2 fields, not one')
    expect(check(apps)).toThrow('apps lookup field "release" reads "runtimes", which the app does not have')
    expect(check(apps, runtimes('customers'), customers)).toThrow('reads "runtimes" through "app_id", which is not a relation of runtimes to apps')
  })

  it('refuses a linked field of another type, a sensitive one, and a filter or sort the linked field does not take', () => {
    expect(check(customers, orders('customers', f.integer().lookup({ via: 'customer_id', field: 'name' })))).toThrow('is integer, but customers.name is text')
    expect(check(customers, orders('customers', f.enum(['gold']).lookup({ via: 'customer_id', field: 'tier' })))).toThrow('has other enum values than customers.tier')
    expect(check(customers, orders('customers', f.text().lookup({ via: 'customer_id', field: 'secret' })))).toThrow('shows "secret", which is sensitive')
    expect(check(customers, orders('customers', f.text().lookup({ via: 'customer_id', field: 'name' }).sortable()))).toThrow('is sortable, but customers.name is not')
  })

  it("refuses a relation to another resource than the linked field's", () => {
    const owned = resource('accounts').table('accounts').fields({ id: f.integer(), owner_id: f.relation('customers') }).primaryKey((r) => r.id)
    const shown = (target: string) => resource('orders').table('orders').fields({ id: f.integer(), account_id: f.relation('accounts'), owner: f.relation(target).lookup({ via: 'account_id', field: 'owner_id' }) }).primaryKey((r) => r.id)
    expect(check(customers, owned, shown('customers'))).not.toThrow()
    expect(check(customers, owned, shown('accounts'))).toThrow('points at accounts, but accounts.owner_id points at customers')
  })

  it('refuses a linked relation of several columns, which it would show only part of', () => {
    const paired = resource('accounts').table('accounts').fields({ id: f.integer(), pair_id: f.relation('pairs').columns(['pair_a', 'pair_b']) }).primaryKey((r) => r.id)
    const shown = resource('orders').table('orders').fields({ id: f.integer(), account_id: f.relation('accounts'), pair: f.relation('pairs').lookup({ via: 'account_id', field: 'pair_id' }) }).primaryKey((r) => r.id)
    expect(check(pairs, paired, shown)).toThrow('orders lookup field "pair" shows "pair_id", a relation of several columns (not implemented)')
  })
})

describe('checkLookups on a lookup that picks one of many records', () => {
  const steps = resource('steps').table('steps').fields({ id: f.integer(), state: f.text() }).primaryKey((r) => r.id)
  const links = resource('step_links').table('step_links')
    .fields({ id: f.integer(), step_id: f.relation('steps'), blocked_by_id: f.relation('steps'), kind: f.text(), secret: f.text().encrypted(), blocked_by_state: f.text().lookup({ via: 'blocked_by_id', field: 'state' }) })
    .primaryKey((r) => r.id)
  const planSteps = (lookup: Record<string, unknown>) => resource('plan_steps').table('plan_steps')
    .fields({ plan_id: f.integer(), step_id: f.relation('steps'), first: f.relation('steps').lookup({ from: 'step_links', via: 'step_id', through: 'step_id', field: 'blocked_by_id', ...lookup }) })
    .primaryKey((r) => [r.plan_id, r.step_id])
  const picks = (lookup: Record<string, unknown>) => check(steps, links, planSteps(lookup))

  it('takes filters on any field of the linked records and on their lookup fields, with related() and {{name}}', () => {
    expect(picks({ filter: "kind = 'blocks'", prefer: ['related(blocked_by_id, plan_steps.step_id, (plan_id = {{plan_id}}))', "blocked_by_state != 'done'"], sort: ['id desc'] })).not.toThrow()
  })

  it('goes through a field holding a key of the resource the linked relation points at', () => {
    expect(picks({ through: 'plan_id' })).toThrow('goes through "plan_id", which holds no key of one field')
  })

  it('names what its filters and order read that the app does not have', () => {
    expect(picks({ filter: "kinds = 'blocks'" })).toThrow('plan_steps lookup field "first" filter: Unknown field "kinds"')
    expect(picks({ filter: "secret = 'x'" })).toThrow('filter: Field "secret" cannot be filtered on')
    expect(picks({ prefer: ['related(blocked_by_id, gone.id)'] })).toThrow('prefer[0]: related(blocked_by_id, gone.id) names a resource or field the app does not have')
    expect(picks({ prefer: ['related(kind, plan_steps.step_id)'] })).toThrow('related(kind, plan_steps.step_id) compares keys of different resources')
    expect(picks({ prefer: ['related(blocked_by_id, plan_steps.step_id, (plan_id = {{step_id}}))'] })).toThrow('Field "plan_id" is integer, but {{step_id}} is relation')
    expect(picks({ sort: ['nope asc'] })).toThrow('sort: ')
  })
})
