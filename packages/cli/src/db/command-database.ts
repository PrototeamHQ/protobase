import { existsSync } from 'node:fs'
import { loadNearestEnvFile } from '../dev/env'
import { defaultConnectionEnv, isConnectionString } from './connection-url'
import { openProjectPostgres, projectPostgresDir } from './project-postgres'

/** The commands that read DATABASE_URL, by their first word; `dev` runs the project's own PostgreSQL itself. */
export const databaseCommands = ['scaffold', 'doctor', 'run', 'migrate', 'migration', 'users', 'organizations', 'token', 'buckets', 'effects', 'eject', 'files', 'encryption', 'import']

/**
 * Whether a command reads DATABASE_URL: not one given a connection string as its first argument, nor one whose --env
 * names another variable, as connection-url.ts resolves them.
 */
export const readsDatabaseUrl = (args: readonly string[], envName: string | undefined) =>
  !(args[0] !== undefined && isConnectionString(args[0])) && (envName === undefined || envName === defaultConnectionEnv)

/**
 * Before a command that reads DATABASE_URL, without one set in the environment or .env: the project's own PostgreSQL
 * when `protobase dev` or create-protobase made .protobase/postgres in `projectDir`, the server a running dev holds or
 * one started for the command. Without that folder nothing changes, so a CI job missing its DATABASE_URL still fails.
 * Returns what leaves the server once the command ends, synchronously.
 */
export const useProjectPostgres = async (projectDir: string, out: (text: string) => void) => {
  loadNearestEnvFile(projectDir)
  if (process.env.DATABASE_URL || !existsSync(projectPostgresDir(projectDir))) return () => undefined
  const pg = await openProjectPostgres(projectDir, (message) => out(`${message}\n`))
  process.env.DATABASE_URL = pg.url
  return pg.stop
}

const signals = ['SIGINT', 'SIGTERM'] as const

/**
 * Runs `stop` once: when the returned function is called, as the command ends, or when the process exits first, as
 * some commands end it, or on SIGINT or SIGTERM. The signal then ends the process as it would have, unless something
 * else in the process handles it.
 */
export const stopOnEnd = (stop: () => void) => {
  const onSignal = (signal: NodeJS.Signals) => {
    end()
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
  }
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    process.off('exit', end)
    for (const signal of signals) process.off(signal, onSignal)
    stop()
  }
  process.on('exit', end)
  for (const signal of signals) process.on(signal, onSignal)
  return end
}
