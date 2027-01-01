import { defineRoles, f, resource } from '@protobase/schema'
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type CompiledQuery, type DatabaseConnection, type Driver } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import type { Deps } from './deps'
import type { LiveTokenRead } from './live/token/live-tokens'
import { readRecord } from './read-service'
import { buildRegistry } from './registry'

// A record of no organization, which only the access of a role that reads every organization finds
class NoneDriver extends DummyDriver {
  override async acquireConnection() {
    return { executeQuery: async ({ sql }: CompiledQuery) => ({ rows: sql.includes('is null') ? [{ id: 1, organization_id: null, kind: 'request' }] : [] }), streamQuery: () => { throw new Error('Not streamed') } } as unknown as DatabaseConnection
  }
}

const row = { id: 1, name: 'Gone', deleted_at: '2026-01-01T00:00:00Z' }

class RowDriver extends DummyDriver {
  override async acquireConnection() {
    return { executeQuery: async () => ({ rows: [row] }), streamQuery: () => { throw new Error('Not streamed') } } as unknown as DatabaseConnection
  }
}

const dbOf = (driver: Driver) => new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => driver, createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })
const db = dbOf(new RowDriver())

describe('the live token of a record read', () => {
  const notes = resource('notes').table('notes').fields({ id: f.integer(), name: f.text(), deleted_at: f.timestamp().optional().readOnly() })
    .primaryKey((r) => r.id).softDelete((r) => r.deleted_at).live()
  const registry = buildRegistry([notes])

  it.each([[true, undefined], [false, 'deleted_at']])('keeps deleted records in with show_deleted only (%s)', async (showDeleted, softDelete) => {
    const seal = vi.fn(async (_trx: unknown, _subject: unknown, _read: LiveTokenRead) => 'token')
    const deps = { db, registry, statementTimeoutMs: 1000, accessOptions: {}, settingsResources: new Set(), hooks: [], liveTokens: { subject: async () => ({}), seal } } as unknown as Deps
    const read = await readRecord(deps, registry.find('notes')!, { user: { id: 'ann', roles: [] } }, [1], showDeleted, {})
    expect(read.token).toBe('token')
    expect(seal.mock.calls[0]![2].model.softDelete).toBe(softDelete)
  })

  it('names fields of the access that finds the record, and refuses what only another reads', async () => {
    const cases = resource('cases').table('cases').fields({ id: f.integer(), organization_id: f.integer().optional(), kind: f.text(), secret: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).live()
    const registry = buildRegistry([cases])
    const roles = defineRoles({ auditor: ['cases.read', { 'cases.read.all_organizations': ['organization_id', 'kind'] }] })
    const seal = vi.fn(async (_trx: unknown, _subject: unknown, _read: LiveTokenRead) => undefined)
    const deps = { db: dbOf(new NoneDriver()), registry, statementTimeoutMs: 1000, accessOptions: { roles }, settingsResources: new Set(), hooks: [], liveTokens: { subject: async () => ({}), seal } } as unknown as Deps
    const session = { user: { id: 'ann', roles: ['auditor'] }, tenant: 1, globalRoles: async () => ['auditor'] }
    const read = (fields: string) => readRecord(deps, registry.find('cases')!, session, [1], false, {}, fields)
    await expect(read('kind,secret')).rejects.toMatchObject({ status: 400 })
    expect(seal).not.toHaveBeenCalled()
    expect((await read('kind')).columns).toContain('kind')
    expect(seal.mock.calls[0]![2].fields).not.toContain('secret')
  })
})
