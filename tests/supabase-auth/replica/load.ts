import { randomBytes } from 'node:crypto'
import postgres from 'postgres'
import { connectServer, databaseUrl, dropDatabase } from '../../../scripts/test-db/templates'
import type { Recording } from '../recording'

// Supabase's database as the recording holds it, on a plain Postgres server: Supabase's roles, created where the
// server has none of that name and given the recorded attributes, settings and memberships; a new database with the
// recorded owner and grants; and in it the `auth` and `public` schemas of the recorded dump, owners and grants included.

/** The password of the roles the tests sign in as, as Supabase's image gives its POSTGRES_PASSWORD. */
const password = 'protobase'
const loginRoles = ['supabase_admin', 'supabase_auth_admin', 'postgres']

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`

// Roles are the server's, not the database's: one an earlier run created stays, and the recorded ALTERs set it again.
// The memberships are granted by the server's superuser: Postgres takes `GRANTED BY supabase_admin` only from the
// superuser that created the cluster, which supabase_admin is in Supabase's image alone.
const rolesSql = (roles: string) =>
  roles
    .replace(/^CREATE ROLE (.+);$/gm, (_, name) => `do $$ begin create role ${name}; exception when duplicate_object then null; end $$;`)
    .replace(/^(GRANT .+) GRANTED BY \S+;$/gm, '$1;')

export const loadReplica = async (serverUrl: string, recording: Recording) => {
  const database = `supabase_auth_${randomBytes(4).toString('hex')}`
  const server = connectServer(15, serverUrl)
  await server.unsafe(rolesSql(recording.roles)).simple()
  for (const role of loginRoles) await server.unsafe(`alter role ${quote(role)} password '${password}'`)
  await server.unsafe(`create database ${quote(database)} owner ${quote(recording.database.owner)}`)
  for (const { grantee, privilege, grantable } of recording.database.grants) {
    await server.unsafe(`grant ${privilege} on database ${quote(database)} to ${grantee === 'public' ? 'public' : quote(grantee)}${grantable ? ' with grant option' : ''}`)
  }
  await server.end()

  // The dump creates `public` as Supabase has it, owned by pg_database_owner, so the database's own goes first.
  const sql = postgres(databaseUrl(database, serverUrl), { max: 1, onnotice: () => {} })
  await sql.unsafe(`drop schema public; ${recording.schema}`).simple()
  await sql.end()

  /** The database's URL, signed in as `role`. */
  const urlAs = (role: string) => {
    const url = new URL(databaseUrl(database, serverUrl))
    url.username = role
    url.password = password
    return url.toString()
  }
  return { database, urlAs, drop: () => dropDatabase(database, serverUrl) }
}
