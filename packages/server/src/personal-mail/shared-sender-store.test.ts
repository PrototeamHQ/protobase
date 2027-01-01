import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { resolveNames } from '../better-auth/names/resolve-names'
import type { StoreSql } from '../better-auth/store/store-sql'
import { signInOrganization } from '../organization-scope/sign-in-organization'
import { sharedSenderReader } from './shared-sender-store'

const names = resolveNames({ schema: undefined, modules: ['auth', 'organizations', 'mail_senders'] })

const captureDb = () => {
  const executed: Array<{ sql: string; parameters: readonly unknown[]; scope: unknown }> = []
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new (class extends DummyDriver {
        override async acquireConnection() {
          return {
            executeQuery: async (query: { sql: string; parameters: readonly unknown[] }) => {
              executed.push({ sql: query.sql, parameters: query.parameters, scope: signInOrganization() })
              return { rows: [] }
            },
            streamQuery: async function* () {},
          }
        }
      })(),
      createIntrospector: (instance) => new PostgresIntrospector(instance),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  })
  return { db, executed }
}

describe('sharedSenderReader', () => {
  it('returns nothing without querying when organizations are enabled and no active organization is given', async () => {
    const store = vi.fn()
    const read = sharedSenderReader(store, { organizations: true, verifiers: [] })
    expect(await read('bob')).toEqual([])
    expect(await read('bob', 'sender-1', null)).toEqual([])
    expect(await read('bob', 'sender-1', '')).toEqual([])
    expect(store).not.toHaveBeenCalled()
  })

  it('scopes the query to shared_organization_id and both memberships inside the active organization', async () => {
    const { db, executed } = captureDb()
    const store: StoreSql = { db, table: names.table, newId: sql`'id'` }
    const read = sharedSenderReader(async () => store, { organizations: true, verifiers: [] })

    await read('bob', 'sender-1', 'org-a')

    expect(executed).toHaveLength(1)
    expect(executed[0]!.scope).toBe('org-a')
    expect(executed[0]!.sql).toContain('"mail_sender"."shared_organization_id" = $')
    expect(executed[0]!.sql).toContain('exists (select 1 from "member" where "member"."organization_id" = $')
    expect(executed[0]!.parameters).toContain('org-a')
  })
})
