import path from 'node:path'
import postgres from 'postgres'
import { freePort } from '../dev/relay-process'
import { userCacheDir } from '../dev/user-cache-dir'
import { databaseUrl, installPostgres, isPostgresRunning, keptPassword, postgresVersion, runningPort, startPostgres, stopPostgres, type PostgresServer } from '../postgres'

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

export type ProjectPostgres = {
  url: string
  dir: string
  port: number
  /** False when the server already ran, such as for a running `protobase dev`: then `stop` leaves it running. */
  started: boolean
  stop: () => void
}

/**
 * The project's own PostgreSQL in `.protobase/postgres`: installed on first use, its data folder made by initdb with a
 * password kept beside it, and the server already running there or started on a free port, with the app's database.
 */
export const openProjectPostgres = async (projectDir: string, onDownload: (message: string) => void): Promise<ProjectPostgres> => {
  if (process.getuid?.() === 0) throw new Error('PostgreSQL does not run as root: run this as another user, or set DATABASE_URL to a Postgres database of yours')
  const dir = projectPostgresDir(projectDir)
  const bin = await installPostgres(postgresInstallDir(), { onDownload })
  const data = path.join(dir, 'data')
  const base = { bin, data, log: path.join(dir, 'postgres.log'), user: 'protobase', password: keptPassword(path.join(dir, 'password')) }
  const running = isPostgresRunning(base)
  const server = { ...base, port: running ? runningPort(data) : await freePort() }
  if (!running) startPostgres(server)
  const stop = () => {
    if (!running) stopPostgres(server)
  }
  await createAppDatabase(server).catch((error: unknown) => {
    stop()
    throw error
  })
  return { url: databaseUrl(server, appDatabase), dir, port: server.port, started: !running, stop }
}
