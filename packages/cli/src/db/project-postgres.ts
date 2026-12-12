import path from 'node:path'
import postgres from 'postgres'
import { freePort } from '../dev/relay-process'
import { userCacheDir } from '../dev/user-cache-dir'
import { databaseUrl, installPostgres, isPostgresRunning, keptPassword, postgresVersion, runningPort, startPostgres, stopPostgres, type PostgresServer } from '../postgres'
import { join, leave, lockProjectPostgres, setStartedByCommand, startedByCommand } from './project-postgres-users'

/** The folder of a project's own PostgreSQL, from the project's folder: its data, password and log. */
export const projectPostgresDir = (projectDir: string) => path.join(projectDir, '.protobase', 'postgres')

/** The database the app's tables go in, beside the server's postgres database. */
export const appDatabase = 'app'

/** The binaries, shared by every project of the user: one install per version and machine in the user's cache folder. */
export const postgresInstallDir = () => path.join(userCacheDir(), 'protobase', 'postgres', `${postgresVersion}-${process.platform}-${process.arch}`)

const createAppDatabase = async (server: PostgresServer) => {
  const sql = postgres(databaseUrl(server), { max: 1, onnotice: () => {} })
  try {
    const [found] = await sql`select 1 from pg_database where datname = ${appDatabase}`
    if (!found) await sql`create database ${sql(appDatabase)}`
  } finally {
    await sql.end()
  }
}

/**
 * Who the server runs for: `started` by this command, `shared` with another command that started it, or `outside`
 * protobase's commands, such as by hand, and left running.
 */
export type ServerOrigin = 'started' | 'shared' | 'outside'

export type ProjectPostgres = {
  url: string
  dir: string
  port: number
  origin: ServerOrigin
  /** Leaves the server, once: the last command to leave one a command started stops it. */
  stop: () => void
}

// Under the lock: the server running in the folder, else one started on a free port; this command joins its users.
const open = async (dir: string, bin: string) => {
  const base = { bin, data: path.join(dir, 'data'), log: path.join(dir, 'postgres.log'), user: 'protobase', password: keptPassword(path.join(dir, 'password')) }
  const running = isPostgresRunning(base)
  if (!running) setStartedByCommand(dir, false)
  const origin: ServerOrigin = !running ? 'started' : startedByCommand(dir) ? 'shared' : 'outside'
  const server = { ...base, port: running ? runningPort(base.data) : await freePort() }
  if (!running) {
    startPostgres(server)
    setStartedByCommand(dir, true)
  }
  return { server, origin, user: join(dir) }
}

/**
 * The project's own PostgreSQL in `.protobase/postgres`: installed on first use, its data folder made by initdb with a
 * password kept beside it, and the server already running there or started on a free port, with the app's database.
 */
export const openProjectPostgres = async (projectDir: string, onDownload: (message: string) => void): Promise<ProjectPostgres> => {
  if (process.getuid?.() === 0) throw new Error('PostgreSQL does not run as root: run this as another user, or set DATABASE_URL to a Postgres database of yours')
  const dir = projectPostgresDir(projectDir)
  const bin = await installPostgres(postgresInstallDir(), { onDownload })
  const unlock = lockProjectPostgres(dir)
  const { server, origin, user } = await open(dir, bin).finally(unlock)
  let left = false
  const stop = () => {
    if (left) return
    left = true
    const unlockToLeave = lockProjectPostgres(dir)
    try {
      if (leave(dir, user)) {
        stopPostgres(server)
        setStartedByCommand(dir, false)
      }
    } finally {
      unlockToLeave()
    }
  }
  await createAppDatabase(server).catch((error: unknown) => {
    stop()
    throw error
  })
  return { url: databaseUrl(server, appDatabase), dir, port: server.port, origin, stop }
}
