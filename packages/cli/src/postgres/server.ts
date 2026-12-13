// A PostgreSQL server of its own in a data folder: made by initdb in UTF-8 with password sign-in, started and stopped
// with pg_ctl on 127.0.0.1 alone (on Windows pg_ctl also drops the administrator rights postgres.exe refuses).
import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { programPath } from './program'

/** A server: the installed bin folder, its data folder and log file, its superuser and port. */
export type PostgresServer = { bin: string; data: string; log: string; user: string; password: string; port: number }

export const databaseUrl = (server: PostgresServer, database = 'postgres') =>
  `postgres://${server.user}:${encodeURIComponent(server.password)}@127.0.0.1:${server.port}/${encodeURIComponent(database)}`

/**
 * The settings the server starts with: 127.0.0.1 alone, and logical replication with room for the change feed's
 * readers (PostgreSQL's defaults of 10 slots and 10 senders, written out).
 */
export const serverOptions = (port: number) => `-p ${port} -c listen_addresses=127.0.0.1 -c wal_level=logical -c max_replication_slots=10 -c max_wal_senders=10`

// pg_ctl start hands its stdout and stderr to the server it starts, so a pipe would never close: the output of each
// program goes to a file beside the data folder, read back when it fails.
const run = (server: PostgresServer, program: string, args: string[]) => {
  const outPath = path.join(path.dirname(server.data), `${program}.out`)
  const out = openSync(outPath, 'w')
  try {
    execFileSync(programPath(server.bin, program), args, { stdio: ['ignore', out, out] })
  } catch (error) {
    throw new Error(`${program} ${args[0]} failed:\n${readFileSync(outPath, 'utf8')}`, { cause: error })
  } finally {
    closeSync(out)
  }
}

/** Whether a server runs in the data folder: pg_ctl status exits 0 when one does, 3 when none does, 4 without a data folder. */
export const isPostgresRunning = (server: Pick<PostgresServer, 'bin' | 'data'>) => {
  const pgCtl = programPath(server.bin, 'pg_ctl')
  if (!existsSync(pgCtl)) return false
  const { status, error } = spawnSync(pgCtl, ['status', '-D', server.data], { stdio: 'ignore' })
  if (error) throw error
  return status === 0
}

/** The port of the server running in `data`, from the fourth line of its postmaster.pid. */
export const runningPort = (data: string) => {
  const lines = readFileSync(path.join(data, 'postmaster.pid'), 'utf8').split('\n')
  const port = Number(lines[3])
  if (!Number.isInteger(port) || port <= 0) throw new Error(`${path.join(data, 'postmaster.pid')} names no port`)
  return port
}

const initdb = (server: PostgresServer) => {
  mkdirSync(path.dirname(server.data), { recursive: true })
  const pwfile = path.join(path.dirname(server.data), 'pwfile')
  writeFileSync(pwfile, `${server.password}\n`, { mode: 0o600 })
  try {
    run(server, 'initdb', [`--pgdata=${server.data}`, '--auth=scram-sha-256', `--username=${server.user}`, `--pwfile=${pwfile}`, '--encoding=UTF8', '--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--locale=C'])
  } finally {
    rmSync(pwfile)
  }
}

/** Whether the data folder holds a database cluster yet. */
export const hasCluster = (data: string) => existsSync(path.join(data, 'PG_VERSION'))

/**
 * Makes the data folder on the first run and starts the server, or keeps the one already running there. A start that
 * fails, such as one that outlasts pg_ctl's wait while the server goes on starting, stops what it started.
 */
export const startPostgres = (server: PostgresServer) => {
  if (!hasCluster(server.data)) initdb(server)
  if (isPostgresRunning(server)) return
  try {
    run(server, 'pg_ctl', ['start', '-w', '-D', server.data, '-l', server.log, '-o', serverOptions(server.port)])
  } catch (error) {
    stopPostgres(server)
    throw error
  }
}

/**
 * Stops the server in the data folder, waiting for it, unless none runs. A server that stopped by itself meanwhile,
 * such as on the Ctrl+C its terminal also sent it, makes pg_ctl stop fail, which is no failure.
 */
export const stopPostgres = (server: Pick<PostgresServer, 'bin' | 'data'>) => {
  if (!isPostgresRunning(server)) return
  const { status, error } = spawnSync(programPath(server.bin, 'pg_ctl'), ['stop', '-w', '-m', 'fast', '-D', server.data], { stdio: 'ignore' })
  if (error) throw error
  if (status !== 0 && isPostgresRunning(server)) throw new Error(`pg_ctl stop could not stop the PostgreSQL server in ${server.data}`)
}
