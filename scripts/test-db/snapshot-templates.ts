import { Kysely, PostgresDialect, sql } from 'kysely'
import pg from 'pg'
import { assistantSchemaSql, authSchemaMigration, consentSchemaSql, jobsSchemaSql, limitsSchemaSql } from '@protobase/server/internal/migrations'
import { buildAuth } from '@protobase/server/internal'
import { queryDdl } from '../../test-support/fixtures/query-ddl'
import { restDdl } from '../../test-support/fixtures/rest-ddl'
import { serverDdl } from '../../test-support/fixtures/server-ddl'
import { storageDdl } from '../../test-support/fixtures/storage-ddl'
import { testClock } from '../../test-support/sql-snapshot/clock'
import type { Template } from './templates'

// The databases `bun run test:record` records the snapshot tests on (test-support/sql-snapshot.ts): each recorded test
// file clones the one it opens. `bun run test:db snapshots` builds them; each takes a second or two. Each is vacuumed
// as it is built, so the planner sees the same visibility map whether autovacuum got to it or not. The real-Postgres
// tests clone some of them too (test-support/postgres-database.ts), which `bun run test:db` builds beside the examples'.

type Db = Kysely<any>

const exec = (db: Db, text: string) => sql.raw(text).execute(db)

const snapshot = (database: string, sources: string[], fill: (db: Db, url: string) => Promise<unknown>, server?: Template['server']) =>
  ({ database, strategy: 'wal_log', sources: ['scripts/test-db/snapshot-templates.ts', ...sources], fill, server }) as const satisfies Template & { fill: unknown }

export const snapshotTemplates = {
  /** An empty database. */
  empty: snapshot('snapshot_empty_test_template', [], async () => {}),
  /** pg_trgm and nothing else. */
  trigram: snapshot('snapshot_trigram_test_template', [], (db) => exec(db, 'create extension pg_trgm')),
  /** The query tests' tables, analyzed. */
  query: snapshot('snapshot_query_test_template', ['test-support/fixtures/query-ddl.ts'], async (db) => {
    await exec(db, queryDdl)
    await exec(db, 'vacuum analyze')
  }),
  /** The query tests' tables with pg_trgm, for trigram indexes. */
  queryTrigram: snapshot('snapshot_query_trigram_test_template', ['test-support/fixtures/query-ddl.ts'], async (db) => {
    await exec(db, 'create extension pg_trgm')
    await exec(db, queryDdl)
    await exec(db, 'vacuum analyze')
  }),
  /** The server tests' fixture (test-support/server.ts), with the limits schema its sign-ins count in and the assistant schema its built-in assistant keeps conversations in. */
  fixture: snapshot('snapshot_fixture_test_template', ['test-support/fixtures/server-ddl.ts', 'packages/server/src/limits', 'packages/server/src/assistant/conversation-table'], async (db) => {
    await exec(db, serverDdl)
    await exec(db, limitsSchemaSql())
    await exec(db, assistantSchemaSql())
    await exec(db, 'vacuum analyze')
  }),
  /** An app moved from Supabase, for `/api/sb/rest/v1`: Supabase's roles and `auth` functions, tables under RLS, functions to call. */
  rest: snapshot('snapshot_rest_test_template', ['test-support/fixtures/rest-ddl.ts'], async (db) => {
    await exec(db, restDdl)
    await exec(db, 'vacuum analyze')
  }),
  /**
   * A migrated Better Auth store with nothing in it, as `protobase migrate` makes it: no users, no signing keys.
   * Every feature with tables of its own is on, so a test turns on any of them over it. With the limits schema its
   * rate limits count in, and the consent records of an app that keeps its own.
   */
  auth: snapshot('snapshot_auth_test_template', ['packages/server/src/better-auth/store', 'packages/server/src/better-auth/names', 'packages/server/src/limits', 'packages/server/src/consent/consent-sql.ts', 'bun.lock'], async (db, url) => {
    const pool = new pg.Pool({ connectionString: url, max: 1 })
    const auth = await buildAuth({
      database: { dialect: new PostgresDialect({ pool }), type: 'postgres' },
      baseURL: 'http://localhost',
      secret: 'auth-store-snapshot-secret-0123456789',
      mailer: false,
      // Turning organizations on makes their default organization; a new store has no users to make its members.
      organizations: { default: { id: 'default', name: 'Default', slug: 'default' } },
      mcp: true,
      personalAccessTokens: { prefix: 'snapshot_' },
      personalMail: ['gmail'],
      signInDevices: true,
      encryptOAuthTokens: true,
      socialProviders: { google: { clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'client-secret' } },
    })
    await exec(db, (await authSchemaMigration(auth))!)
    await exec(db, limitsSchemaSql())
    await exec(db, consentSchemaSql())
    // A template holds no clock values: the steps' record keeps no time it was applied, and the default organization
    // takes the time the tests run at, so a recording does not depend on when the template was built.
    await exec(db, 'update auth_steps set applied_at = null')
    await exec(db, `update organization set created_at = '${testClock.toISOString()}'`)
    await pool.end()
  }),
  /** A restored Supabase `storage` schema with buckets and policies, for `/api/sb/storage/v1`. */
  storage: snapshot('snapshot_storage_test_template', ['test-support/fixtures/storage-ddl.ts'], (db) => exec(db, storageDdl)),
  /** The jobs schema, as `protobase migration` writes it, and the limits schema the public forms and workflows count in. */
  jobs: snapshot('snapshot_jobs_test_template', ['packages/server/src/jobs', 'packages/server/src/limits'], async (db) => {
    await exec(db, jobsSchemaSql())
    await exec(db, limitsSchemaSql())
  }),
  /**
   * On Supabase's Postgres image, a database as a dedicated Protobase Cloud instance has it, with the schema
   * `extensions` the tenant `postgres`'s own. A clone belongs to whoever made it, so a test makes the tenant its owner
   * and switches to it itself.
   */
  supabaseTenant: snapshot(
    'snapshot_supabase_tenant_test_template',
    ['test-support/supabase-postgres'],
    (db) =>
      exec(
        db,
        `create schema extensions authorization postgres;
        grant usage on schema extensions to anon, authenticated, service_role;
        grant usage on schema public to anon, authenticated, service_role;`,
      ),
    'supabase',
  ),
}

export type SnapshotTemplateKey = keyof typeof snapshotTemplates

/** The templates the real-Postgres tests clone. */
export const realPostgresTemplates = ['empty', 'auth', 'jobs', 'storage', 'trigram'] as const satisfies readonly SnapshotTemplateKey[]

/** Fills the template database at `url`. */
export const fillSnapshotTemplate = async (key: SnapshotTemplateKey, url: string) => {
  const db = new Kysely<any>({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 1 }) }) })
  await snapshotTemplates[key].fill(db, url)
  await db.destroy()
}
