import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import postgres from 'postgres'
import { recordingDir, recordingFiles, type DatabaseRecording } from '../recording'
import { recordActions, type StatementLog } from './actions'
import { authApi } from './auth-api'
import { recordCodeSignInNulls } from './code-sign-in-nulls'
import { statementsOf } from './postgres-log'

// Records tests/supabase-auth/recording/ from a stack tests/supabase-auth/stack.sh started: run by record.sh, which
// passes the database's container as the argument and the stack's variables in the environment.

const container = process.argv[2]
if (!container) throw new Error('Pass the stack database container')
const admin = postgres(process.env.TEST_SUPABASE_STACK_URL!, { max: 1, onnotice: () => {} })
const api = authApi(process.env.TEST_SUPABASE_AUTH_URL!, process.env.TEST_SUPABASE_AUTH_JWT_SECRET!)

const inContainer = (...command: string[]) => execFileSync('docker', ['exec', container, ...command], { encoding: 'utf8', maxBuffer: 1 << 26 })
// pg_dump and pg_dumpall wrap their output in psql's \restrict meta-commands, which only psql reads.
const withoutMetaCommands = (sql: string) => sql.split('\n').filter((line) => !line.startsWith('\\')).join('\n')

// Every statement is logged with its parameters, which Supabase's image leaves off.
await admin`alter system set log_min_duration_statement = 0`
await admin`select pg_reload_conf()`
const logLines = () => {
  const logs = spawnSync('docker', ['logs', container], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (logs.error) throw logs.error
  if (logs.status !== 0) throw new Error(`docker logs ${container} exited with ${logs.status}`)
  const lines = logs.stderr.split('\n')
  lines.pop()
  return lines
}
// The server writes a statement's log line before it answers, and Docker collects it a moment later.
const log: StatementLog = {
  during: async (act) => {
    const from = logLines().length
    await act()
    await new Promise((resolve) => setTimeout(resolve, 1000))
    return statementsOf(logLines().slice(from), 'supabase_auth_admin')
  },
}

// Everything is recorded before any file is written, so a recording that fails leaves the committed one whole.
const roles = withoutMetaCommands(inContainer('pg_dumpall', '-U', 'supabase_admin', '-h', '127.0.0.1', '--roles-only', '--no-role-passwords'))
const schema = withoutMetaCommands(inContainer('pg_dump', '-U', 'supabase_admin', '-h', '127.0.0.1', '-d', 'postgres', '--schema-only', '-n', 'auth', '-n', 'public'))
const [database] = await admin<DatabaseRecording[]>`select pg_get_userbyid(datdba) as owner,
  (select coalesce(json_agg(json_build_object('grantee', case when a.grantee = 0 then 'public' else pg_get_userbyid(a.grantee) end, 'privilege', a.privilege_type, 'grantable', a.is_grantable) order by a.grantee, a.privilege_type), '[]')
   from aclexplode(datacl) a where a.grantee <> datdba) as grants
  from pg_database where datname = 'postgres'`
const actions = await recordActions(api, admin, log)
const codeSignInNulls = await recordCodeSignInNulls(api, admin)
const asJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

await mkdir(recordingDir, { recursive: true })
await writeFile(recordingFiles.roles, roles)
await writeFile(recordingFiles.schema, schema)
await writeFile(recordingFiles.database, asJson(database))
await writeFile(recordingFiles.actions, asJson(actions))
await writeFile(recordingFiles.codeSignInNulls, asJson(codeSignInNulls))
await admin.end()
for (const file of Object.values(recordingFiles)) console.log(`wrote ${file}`)
