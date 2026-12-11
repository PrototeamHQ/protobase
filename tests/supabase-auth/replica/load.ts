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
// Two runs creating a role at once collide on the catalogue's unique index rather than on the role's name.
// The memberships are granted by the server's superuser: Postgres takes `GRANTED BY supabase_admin` only from the
// superuser that created the cluster, which supabase_admin is in Supabase's image alone.
const rolesSql = (roles: string) =>
  roles
    .replace(/^CREATE ROLE (.+);$/gm, (_, name) => `do $$ begin create role ${name}; exception when duplicate_object or unique_violation then null; end $$;`)
    .replace(/^(GRANT .+) GRANTED BY \S+;$/gm, '$1;')

/** Supabase's roles on the server, with a password for each role the tests sign in as that has none yet. */
const loadRoles = async (server: postgres.Sql, roles: string) => {
  // The recording makes `postgres` an ordinary role; a server whose own superuser has that name would lose it.
  const [superuser] = await server`select 1 from pg_roles where rolname = 'postgres' and rolsuper`
  if (superuser) throw new Error("The tests' Postgres has a superuser named postgres, which the Supabase recording makes an ordinary role: use a server whose superuser has another name, such as the docker-compose one")
  await server.unsafe(rolesSql(roles)).simple()
  // A role that already has a password keeps it: a login of the server's own is left as it is.
  for (const { rolname } of await server<{ rolname: string }[]>`select rolname from pg_authid where rolname in ${server(loginRoles)} and rolpassword is null`) {
    await server.unsafe(`alter role ${quote(rolname)} password '${password}'`)
  }
}

/** Fails, naming the role, when a role the tests sign in as kept a password of its own that the tests do not know. */
const checkLogins = async (serverUrl: string) => {
  for (const role of loginRoles) {
    const url = new URL(serverUrl)
    url.username = role
    url.password = password
    const sql = connectServer(15, url.toString())
    const refused = await sql`select 1`.then(
      () => false,
      (error: { code?: string }) => {
        if (error.code !== '28P01') throw error
        return true
      },
    )
    await sql.end()
    if (refused) throw new Error(`The role ${role} on the tests' Postgres has a password of its own, which the replica leaves as it is: use a server without that login, such as the docker-compose one`)
  }
}

const createDatabase = async (server: postgres.Sql, database: string, { owner, grants }: Recording['database']) => {
  await server.unsafe(`create database ${quote(database)} owner ${quote(owner)}`)
  for (const { grantee, privilege, grantable } of grants) {
    await server.unsafe(`grant ${privilege} on database ${quote(database)} to ${grantee === 'public' ? 'public' : quote(grantee)}${grantable ? ' with grant option' : ''}`)
  }
}

/** Loads the recording into a new database; one this call created is dropped again when loading fails. */
export const loadReplica = async (serverUrl: string, recording: Recording) => {
  const database = `supabase_auth_${randomBytes(4).toString('hex')}`
  const server = connectServer(15, serverUrl)
  let loaded = false
  try {
    await loadRoles(server, recording.roles)
    await checkLogins(serverUrl)
    await createDatabase(server, database, recording.database)
    // The dump creates `public` as Supabase has it, owned by pg_database_owner, so the database's own goes first.
    const sql = postgres(databaseUrl(database, serverUrl), { max: 1, onnotice: () => {} })
    await sql.unsafe(`drop schema public; ${recording.schema}`).simple().finally(() => sql.end())
    loaded = true
  } finally {
    await server.end()
    if (!loaded) await dropDatabase(database, serverUrl)
  }

  /** The database's URL, signed in as `role`. */
  const urlAs = (role: string) => {
    const url = new URL(databaseUrl(database, serverUrl))
    url.username = role
    url.password = password
    return url.toString()
  }
  return { database, urlAs, drop: () => dropDatabase(database, serverUrl) }
}
