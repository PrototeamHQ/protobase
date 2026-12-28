import type { ScopedDb } from '@protobase/query'
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { assistantRecords } from '../assistant/records'
import type { Deps } from '../deps'
import { targetRecords } from './records'

vi.mock('../assistant/records', () => ({ assistantRecords: vi.fn() }))

const session = { user: { id: 'ann', roles: [] } }

describe('targetRecords', () => {
  it('runs one call after another and schedules the deletes of removed files only once committed', async () => {
    const add = vi.fn(async () => {})
    const steps: string[] = []
    vi.mocked(assistantRecords).mockImplementation((deps) => ({
      update: async (resource: string) => {
        steps.push(`start ${resource}`)
        await deps.files!.schedule.add([{ provider: 'local', path: resource, due: new Date(0) }])
        steps.push(`end ${resource}`)
      },
    }) as unknown as ReturnType<typeof assistantRecords>)
    const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })
    const deps = { files: { schedule: { add } } } as unknown as Deps
    await db.transaction().execute(async (trx) => {
      const { records, committed } = targetRecords(deps, session, Object.assign(trx, { unscoped: () => trx }) as unknown as ScopedDb)
      await Promise.all([records.update('a', 1, {}), records.update('b', 1, {})])
      expect(steps).toEqual(['start a', 'end a', 'start b', 'end b'])
      expect(add).not.toHaveBeenCalled()
      await committed()
    })
    expect(add).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ path: 'a' }), expect.objectContaining({ path: 'b' })])
  })
})
