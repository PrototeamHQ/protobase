import { readFile } from 'node:fs/promises'
import path from 'node:path'

// What tests/supabase-auth/record.sh records from Supabase's Postgres image and Supabase Auth, and the replica
// (tests/supabase-auth/replica/) plays back on a plain Postgres: the roles, the `auth` and `public` schemas as Supabase
// leaves them, the database's owner and grants, and the SQL Supabase Auth runs for each action.

export const recordingDir = path.join(import.meta.dirname, 'recording')

export const recordingFiles = {
  /** `pg_dumpall --roles-only --no-role-passwords`, without psql's meta-commands. */
  roles: path.join(recordingDir, 'roles.sql'),
  /** `pg_dump --schema-only -n auth -n public` of the database Supabase Auth migrated, without psql's meta-commands. */
  schema: path.join(recordingDir, 'schema.sql'),
  database: path.join(recordingDir, 'database.json'),
  actions: path.join(recordingDir, 'actions.json'),
  codeSignInNulls: path.join(recordingDir, 'code-sign-in-nulls.json'),
}

/** The owner of Supabase's `postgres` database and its grants, as `aclexplode` lists them. */
export type DatabaseRecording = { owner: string; grants: { grantee: string; privilege: string; grantable: boolean }[] }

/** One statement Supabase Auth ran, as the server logged it: its SQL and its parameters as text. */
export type Statement = { sql: string; params: (string | null)[] }

/**
 * One run of an action: when it started, the values it was given or found (the user's email, id and metadata before
 * it, a session's id, the password and metadata it was sent), Supabase Auth's answer, and the statements it ran.
 */
export type Run = {
  startedAt: string
  context: { email: string; userId: string; sessionId?: string; password?: string; data?: Record<string, unknown>; before?: Record<string, unknown> }
  status: number
  statements: Statement[]
}

/**
 * Each action recorded twice, on different users with different values: a parameter that differs between the two runs
 * is one the replica makes anew, every other is Supabase Auth's constant.
 */
export type ActionName = 'signUp' | 'passwordSignIn' | 'passwordSignInRefused' | 'codeSignIn' | 'updateOwnUser' | 'ban:24h' | 'ban:none'
export type ActionsRecording = Record<ActionName, [Run, Run]>

/** A column of auth.users that, when NULL, makes Supabase Auth refuse a one-time-code sign-in, with its answer. */
export type CodeSignInNull = { column: string; status: number }

export const readRecording = async () => ({
  roles: await readFile(recordingFiles.roles, 'utf8'),
  schema: await readFile(recordingFiles.schema, 'utf8'),
  database: JSON.parse(await readFile(recordingFiles.database, 'utf8')) as DatabaseRecording,
  actions: JSON.parse(await readFile(recordingFiles.actions, 'utf8')) as ActionsRecording,
  codeSignInNulls: JSON.parse(await readFile(recordingFiles.codeSignInNulls, 'utf8')) as CodeSignInNull[],
})

export type Recording = Awaited<ReturnType<typeof readRecording>>
