import { f, resource } from '@protobase/schema'
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type DatabaseConnection } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import type { Deps } from './deps'
import type { LiveTokenRead } from './live/token/live-tokens'
import { readRecord } from './read-service'
import { buildRegistry } from './registry'

const row = { id: 1, name: 'Gone', deleted_at: '2026-01-01T00:00:00Z' }

class RowDriver extends DummyDriver {
  override async acquireConnection() {
    return { executeQuery: async () => ({ rows: [row] }), streamQuery: () => { throw new Error('Not streamed') } } as unknown as DatabaseConnection
  }
}

const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new RowDriver(), createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })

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
})
