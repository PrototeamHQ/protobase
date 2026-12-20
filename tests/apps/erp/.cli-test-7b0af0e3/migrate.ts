import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { appAuthOptions, createAuth, noInput, organizationsInput, storeNames } from '@protobase/server/internal'
import { recordInsert } from '../../../../packages/cli/src/migration/record/record-block'
import { recordMigration } from '../../../../packages/cli/src/migration/snapshot/run-migration'
import { protobaseVersion } from '../../../../packages/cli/src/version/version'
const schema = process.env.TEST_AUTH_SCHEMA!
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
await pool.query(`create schema ${schema}`)
await pool.query(`create sequence ${schema}.user_ids`)
const auth = createAuth(appAuthOptions({ baseURL: 'http://localhost:1', secret: 'integration-test-secret-integration-test', schema }, { db: new Kysely<any>({ dialect: new PostgresDialect({ pool }) }) }))
const folder = await mkdtemp(path.join(tmpdir(), 'protobase-cli-test-auth-'))
const dir = path.join(folder, 'db/migrations')
const target = { names: storeNames(auth), organizationsOn: Boolean(auth.organizations), organizations: organizationsInput(auth.organizations?.options) }
const modules = { limits: noInput, ...(process.env.TEST_SUPABASE_API === 'true' && { function_privileges: noInput }) }
const { change } = await recordMigration({ projectDir: folder, dir, auth: target, modules, database: undefined, protobaseVersion, newId: randomUUID })
const { next } = change!
const record = { id: next.endsAt.id, number: null, name: `protobase ${protobaseVersion}`, protobaseVersion, model: { model: next.model, modelHash: next.modelHash, physical: next.physical }, decisions: next.decisions, additive: true, completed: true }
await pool.query([...change!.tables, ...change!.objects].map(({ text }) => text).join('\n') + recordInsert(record, null))
await rm(folder, { recursive: true, force: true })
await pool.end()
process.exit(0)
