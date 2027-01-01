import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createAdmin } from '@protobase/server'
import { tasks, tasksView } from './reader-fields'
import '../../test-support/load-server'

const db = new Kysely<any>({
  dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (kysely) => new PostgresIntrospector(kysely), createQueryCompiler: () => new PostgresQueryCompiler() },
})

describe('the reader fields example', () => {
  it('declares a read-only reader field, which the sidebar marks the records by', async () => {
    expect(tasks.toModel().readers!.is_favorite).toMatchObject({ type: 'boolean', readOnly: true, nullable: true, reader: { reads: ['id'] } })
    expect(tasksView.toModel().nav?.recent?.marks).toEqual({ strong: 'is_favorite' })
    await expect(createAdmin({ resources: [tasks], views: [tasksView], db, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }) })).resolves.toHaveProperty('fetch', expect.any(Function))
  })
})
