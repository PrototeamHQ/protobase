import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import postgres from 'postgres'

export const root = path.resolve(__dirname, '../../../..')
export const bin = path.join(root, 'packages/cli/bin/protobase-source.mjs')
// Arguments that run a TypeScript file of the repository on the test's own runtime: Bun loads it itself, Node
// through tsx.
export const typescriptArgs = (file: string) => (process.versions.bun ? [file] : ['--import', 'tsx', file])

export const run = (args: string[], cwd: string, env: Record<string, string>, stdin?: string) => runFile(process.execPath, args, cwd, env, stdin)

// An executable of its own, such as the compiled serve runtime, rather than the test's runtime.
export const runFile = (file: string, args: string[], cwd: string, env: Record<string, string>, stdin?: string) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(file, args, { cwd, env: { ...process.env, ...env } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
    child.stdin.end(stdin)
  })

const secret = 'integration-test-secret-integration-test'

// The ERP's orders name their owner by an integer id, so users take theirs from a sequence the migration makes.
const hooksFile = `import { sql } from 'kysely'
import type { AuthHooks } from '@protobase/server'
export const generateUserId: AuthHooks['generateUserId'] = async ({ db }) =>
  (await sql<{ id: string }>\`select nextval(\${\`\${process.env.TEST_AUTH_SCHEMA}.user_ids\`}::regclass)::text as id\`.execute(db)).rows[0]!.id
`

const configFile = (url: boolean, supabaseApi: boolean) => `import erp from '../protobase.config'
export default ({ env }: { env: Record<string, string | undefined> }) => ({
  ${url ? "url: 'http://localhost:1'," : ''}
  ${supabaseApi ? 'supabaseApi: true,' : ''}
  secret: '${secret}',
  auth: { schema: env.TEST_AUTH_SCHEMA },
  authenticate: { tenant: 1 },
  documents: { renderers: ['@protobase/documents/server'] },
  modules: erp.modules,
})
`

// The ERP's resources, documents and roles, which the project's config/ re-exports for the convention to find.
const resourcesFile = "export * from '../../config'\n"
const rolesFile = "export { roles } from '../../config/roles'\n"

// The auth store's tables in the project's own schema and the limits schema sign-in counts its tries in, with the
// functions' privileges of the Supabase-compatible API when TEST_SUPABASE_API is true, as
// `protobase migration` records them in a snapshot of a folder of its own and `protobase migrate` applies them, so the
// record of migrations has them too.
const migrateFile = `import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { appAuthOptions, createAuth, latestModules, modelHash, noInput, organizationsInput, storeNames } from '@protobase/server/internal'
import { recordInsert } from '../../../../packages/cli/src/migration/record/record-block'
import { recordMigration } from '../../../../packages/cli/src/migration/snapshot/run-migration'
import { protobaseVersion } from '../../../../packages/cli/src/version/version'
const schema = process.env.TEST_AUTH_SCHEMA!
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
await pool.query(\`create schema \${schema}\`)
await pool.query(\`create sequence \${schema}.user_ids\`)
const auth = createAuth(appAuthOptions({ baseURL: 'http://localhost:1', secret: '${secret}', schema }, { db: new Kysely<any>({ dialect: new PostgresDialect({ pool }) }) }))
const folder = await mkdtemp(path.join(tmpdir(), 'protobase-cli-test-auth-'))
const dir = path.join(folder, 'db/migrations')
const target = { names: storeNames(auth), organizationsOn: Boolean(auth.organizations), organizations: organizationsInput(auth.organizations?.options) }
const modules = { limits: noInput, ...(process.env.TEST_SUPABASE_API === 'true' && { function_privileges: noInput }) }
const { change } = await recordMigration({ projectDir: folder, dir, auth: target, modules, database: undefined, protobaseVersion, newId: randomUUID })
const { next } = change!
// The ERP's database has the jobs schema, which the jobs of its modules need.
const model = { ...next.model, modules: { ...next.model.modules, ...latestModules({ jobs: noInput }) } }
const record = { id: next.endsAt.id, number: null, name: \`protobase \${protobaseVersion}\`, protobaseVersion, model: { model, modelHash: modelHash(model), physical: next.physical }, decisions: next.decisions, additive: true, completed: true }
await pool.query([...change!.tables, ...change!.objects].map(({ text }) => text).join('\\n') + recordInsert(record, null))
await rm(folder, { recursive: true, force: true })
await pool.end()
process.exit(0)
`

/**
 * A throwaway project inside tests/apps/erp (so it resolves the same packages) with its own Better Auth store, in a
 * schema of the database at `databaseUrl` that `dispose` drops. It selects the ERP's modules, and its config/ re-exports
 * the ERP's resources and roles, which its bottom bar names, and auth/hooks.ts takes user ids from a sequence of its own. With `url: false` its config
 * sets no `url`, as a project whose `.env` leaves PROTOBASE_URL unset; with `supabaseApi: true` it serves the
 * Supabase-compatible API, and its record of migrations has the functions' privileges that needs.
 */
export const createAuthProject = async (databaseUrl: string, { url = true, supabaseApi = false } = {}) => {
  const suffix = randomBytes(4).toString('hex')
  const schema = `protobase_cli_test_${suffix}`
  const projectDir = path.join(root, 'tests/apps/erp', `.cli-test-${suffix}`)
  const env = { DATABASE_URL: databaseUrl, TEST_AUTH_SCHEMA: schema }

  await mkdir(projectDir, { recursive: true })
  await mkdir(path.join(projectDir, 'auth'), { recursive: true })
  await mkdir(path.join(projectDir, 'config'), { recursive: true })
  await writeFile(path.join(projectDir, 'auth/hooks.ts'), hooksFile)
  await writeFile(path.join(projectDir, 'config/index.ts'), resourcesFile)
  await writeFile(path.join(projectDir, 'config/roles.ts'), rolesFile)
  await writeFile(path.join(projectDir, 'protobase.config.ts'), configFile(url, supabaseApi))
  await writeFile(path.join(projectDir, 'migrate.ts'), migrateFile)
  const migrated = await run(typescriptArgs(path.join(projectDir, 'migrate.ts')), projectDir, { ...env, TEST_SUPABASE_API: String(supabaseApi) })
  if (migrated.status !== 0) throw new Error(`auth store migration failed:\n${migrated.stderr}`)

  const dispose = async () => {
    await rm(projectDir, { recursive: true, force: true })
    const cleanup = postgres(databaseUrl, { max: 1, onnotice: () => {} })
    await cleanup.unsafe(`drop schema if exists ${schema} cascade`)
    await cleanup.end()
  }
  return { projectDir, env, dispose }
}
