import { describe, expect, it } from 'vitest'
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { rankCheck, rankRefusal } from './rank-check'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import { ranksAbove } from './write-checks'

const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), status: f.text().filterable(), position: f.integer().sortable() })
  .primaryKey((r) => r.id)
  .position((r) => r.position, { after: { resource: 'links', field: 'task_id', key: 'depends_on_id', while: 'status != "done"' } })
const links = resource('links').table('links').fields({ task_id: f.relation('tasks'), depends_on_id: f.relation('tasks') }).primaryKey((r) => [r.task_id, r.depends_on_id])
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), position: f.integer().sortable() }).primaryKey((r) => r.id).position((r) => r.position)

const registry = buildRegistry([tasks, links, notes])
const deps = { registry, accessOptions: {}, settingsResources: new Set(), hooks: [] } as unknown as Deps
const ann = { user: { id: 'ann', roles: ['admin'] } }
const accessTo = (name: string) => requestAccess(deps, registry.find(name)!, ann)

describe('rankCheck', () => {
  it('checks nothing for a position without `after`', async () => {
    expect(rankCheck(deps, await accessTo('notes'), null)).toEqual([])
  })

  it('finds a pair the written record newly ranks wrong, with its rank as read in place of its rank as written', async () => {
    const [found, raise] = rankCheck(deps, await accessTo('tasks'), 4).map((statement) => statement.compile(db))
    expect(found!.sql).toMatch(/^select set_config\(\$1, coalesce\(\(select json_build_object\('record', .+ from \(select l\.dependent, l\.depended, d\.rank as dependent_rank, p\.rank as depended_rank/s)
    expect(found!.sql).toContain(`and not (case when x.dependent = (select w."id" from json_populate_record(null::"tasks", `)
    expect(found!.parameters).toContain(4)
    expect(raise!.sql).toContain(`errcode = '${ranksAbove}', message = 'A write check refused the write', detail = current_setting('protobase.write_check', true)`)
  })

  it('answers the pair in its detail as the 409 a write in a transaction gives', async () => {
    const error = Object.assign(new Error('refused'), { code: ranksAbove, detail: '{"record": 4, "dependsOn": "2"}' })
    expect(rankRefusal(await accessTo('tasks'), error)).toMatchObject({ status: 409, slug: 'ranks-above-dependency', detail: 'tasks 4 cannot rank above 2, which it depends on', extras: { record: 4, dependsOn: '2' } })
  })
})
