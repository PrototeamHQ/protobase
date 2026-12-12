import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { f, resource, type ResourceModel } from '@protobase/schema'
import { moduleDifference } from '../src/schema-modules/module-difference'
import { neededModules } from '../src/schema-modules/needed-modules'
import { changesModule } from '../src/changes/changes-module'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 })

// The change capture as `migrate-release` reads it back: a live table is current only once it logs its old rows whole,
// and a live table only the change stream serves, with no trigger, is current once it does.

const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id).live().toModel()
const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id).live({ triggers: false }).toModel()
const input = (models: ResourceModel[]) => neededModules({ models, views: [], jobs: [], signIn: false }).changes!

describe.skipIf(!(await postgresTemplateReady('empty')))('the change capture read back from Postgres', () => {
  let pg: PostgresDatabase

  beforeAll(async () => {
    pg = await openPostgresDatabase('empty')
    await pg.exec('create table rooms (id integer primary key, name text); create table notes (id integer primary key, body text);')
  })

  afterAll(async () => {
    await pg?.close()
  })

  const read = async (models: ResourceModel[]) => (await changesModule.read(pg.db, input(models)))?.resources?.triggers ?? {}
  const migrate = async (models: ResourceModel[]) => {
    const { sql } = moduleDifference(changesModule, input(models), await changesModule.read(pg.db, input(models)))
    if (sql) await pg.exec(sql)
    return sql
  }

  it("reads a live table's matching triggers as current only once it logs its old rows whole", async () => {
    await migrate([rooms])
    const wanted = moduleDifference(changesModule, input([rooms]), undefined).model.resources!.triggers!.rooms!
    expect((await read([rooms])).rooms).toEqual(wanted)
    await pg.exec('alter table rooms replica identity default')
    expect((await read([rooms])).rooms).toEqual({ ...wanted, digest: '' })
    expect(await migrate([rooms])).toContain('alter table "rooms" replica identity full')
    expect((await read([rooms])).rooms).toEqual(wanted)
  })

  it('reads a live table only the change stream serves as current once it logs its old rows whole, so a second migration writes nothing', async () => {
    const both = [rooms, notes]
    expect((await read(both)).notes).toBeUndefined()
    expect(await migrate(both)).toContain('alter table "notes" replica identity full')
    expect((await read(both)).notes).toEqual(moduleDifference(changesModule, input(both), undefined).model.resources!.triggers!.notes)
    expect(await migrate(both)).toBeFalsy()
  })
})
