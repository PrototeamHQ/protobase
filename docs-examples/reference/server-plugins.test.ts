import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import reviewTools from './server-plugins'
import '../../test-support/load-server'

const db = new Kysely<any>({
  dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (kysely) => new PostgresIntrospector(kysely), createQueryCompiler: () => new PostgresQueryCompiler() },
})

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), title: f.text(), estimate: f.integer() })
  .primaryKey((r) => r.id)

describe('the server plugins example', () => {
  it("adds its page, flow, reader field and function to an app with tasks, and passes the app's startup checks", async () => {
    const admin = await createAdmin({ resources: [tasks], views: [view<typeof tasks>('tasks')], db, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }), serverPlugins: [{ plugin: reviewTools, settings: { largeFrom: 5 }, source: 'review-tools' }] })
    const meta = await (await admin.request('/api/meta')).json()
    expect(meta.pages.map((entry: { name: string }) => entry.name)).toContain('review')
    expect(meta.views[0].actions.map((action: { name: string }) => action.name)).toEqual(['request-review'])
    expect(meta.resources[0].fields.is_large).toMatchObject({ type: 'boolean', reader: { reads: ['estimate'] } })
  })
})
