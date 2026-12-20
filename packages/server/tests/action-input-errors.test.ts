import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// Pools make disks through an operation whose JSON inputs a rule checks key by key; a database check keeps its label
// short. Pools also take a note, a text of at most 20 characters.
const pools = resource('pools')
  .table('pools')
  .fields({ id: f.integer().readOnly(), name: f.text(), note: f.text().max(20).optional() })
  .primaryKey((r) => r.id)
  .access({ read: () => true, list: () => true, update: () => true })

const diskIssues = (inputs: { name?: unknown; capacity_gib?: unknown }) => [
  ...(typeof inputs.name === 'string' && inputs.name.endsWith('.qcow2') ? [] : [{ field: 'inputs' as const, path: ['name'], message: 'A disk name ends in .qcow2' }]),
  ...(Number.isInteger(inputs.capacity_gib) && Number(inputs.capacity_gib) >= 1 && Number(inputs.capacity_gib) <= 65536 ? [] : [{ field: 'inputs' as const, path: ['capacity_gib'], message: 'Give a whole number of GiB from 1 to 65536' }]),
]

const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly(), kind: f.text(), label: f.text(), inputs: f.json() })
  .primaryKey((r) => r.id)
  .access({ read: () => true, list: () => true, create: () => true })
  .validate((operation) => {
    const issues = diskIssues(operation.inputs as Record<string, unknown>)
    return issues.length > 0 ? issues : undefined
  })
  .checks({ operations_label_short: { label: 'Keep the label to 12 characters', field: 'label' } })

const poolsView = view<typeof pools>('pools').actions((a) => [
  a.create('create_disk', {
    label: 'Create disk',
    resource: 'operations',
    inputs: (i) => [i.text('name', { label: 'Name' }), i.integer('capacity_gib', { label: 'Size in GiB' }), i.text('label', { label: 'Label' })],
    values: { kind: 'pool.create_disk', label: '{{@form.label}}', inputs: { pool_id: '{{id}}', name: '{{@form.name}}', capacity_gib: '{{@form.capacity_gib}}' } },
  }),
  a.update('annotate', { label: 'Annotate', inputs: (i) => [i.text('remark', { label: 'Remark' })], set: { note: '{{remark}}' } }),
])

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`create table pools (id integer primary key, name text not null, note text);
    create table operations (id integer generated always as identity primary key, kind text not null, label text not null constraint operations_label_short check (length(label) <= 12), inputs jsonb not null);
    insert into pools values (1, 'fast', null)`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [pools, operations], views: [poolsView], db, authenticate: testAuthenticator })
})
afterAll(async () => { await db.destroy() })

const headers = { authorization: `Bearer ${signTestToken({ sub: 'ann', roles: ['operator'] })}`, 'content-type': 'application/json', 'if-match': '*' }
const run = async (verb: 'create' | 'update', body: unknown) => {
  const response = await app.request(`/api/v1/pools/1:${verb}`, { method: 'POST', headers, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

describe("an action's refused write", () => {
  it('names the input that filled each key of a JSON field a rule refused', async () => {
    const refused = await run('create', { action: 'create_disk', inputs: { name: 'root', capacity_gib: 0, label: 'Root' } })
    expect(refused.status).toBe(400)
    expect(refused.body.errors).toEqual([
      { field: 'inputs', path: ['name'], code: 'invalid-record', message: 'A disk name ends in .qcow2', input: 'name' },
      { field: 'inputs', path: ['capacity_gib'], code: 'invalid-record', message: 'Give a whole number of GiB from 1 to 65536', input: 'capacity_gib' },
    ])
  })

  it('names the input that filled the field a declared database check is about', async () => {
    const refused = await run('create', { action: 'create_disk', inputs: { name: 'root.qcow2', capacity_gib: 20, label: 'A label far too long' } })
    expect(refused.status).toBe(400)
    expect(refused.body.errors).toEqual([{ field: 'label', code: 'operations_label_short', message: 'Keep the label to 12 characters', input: 'label' }])
    expect((await run('create', { action: 'create_disk', inputs: { name: 'root.qcow2', capacity_gib: 20, label: 'Root' } })).status).toBe(201)
  })

  it("names the input an update action's set wrote into the field a field check refused", async () => {
    const refused = await run('update', { action: 'annotate', inputs: { remark: 'A remark longer than twenty characters' } })
    expect(refused.status).toBe(400)
    expect(refused.body.errors).toEqual([expect.objectContaining({ field: 'note', code: 'invalid-value', params: { max: 20 }, input: 'remark' })])
  })
})
