import { existsSync } from 'node:fs'
import { loadNearestEnvFile } from '../dev/env'
import { openProjectPostgres, projectPostgresDir } from './project-postgres'

/** The commands that read DATABASE_URL, by their first word; `dev` runs the project's own PostgreSQL itself. */
export const databaseCommands = ['scaffold', 'doctor', 'run', 'migrate', 'migration', 'users', 'organizations', 'token', 'buckets', 'effects', 'eject', 'files', 'encryption', 'import']

/**
 * Before a command that reads DATABASE_URL, without one set in the environment or .env: the project's own PostgreSQL
 * when `protobase dev` or create-protobase made .protobase/postgres in `projectDir`, the server a running dev holds or
 * one started for the command. Without that folder nothing changes, so a CI job missing its DATABASE_URL still fails.
 * Returns what stops the server once the command ends, synchronously: nothing for a server that already ran.
 */
export const useProjectPostgres = async (projectDir: string, out: (text: string) => void) => {
  loadNearestEnvFile(projectDir)
  if (process.env.DATABASE_URL || !existsSync(projectPostgresDir(projectDir))) return () => undefined
  const pg = await openProjectPostgres(projectDir, (message) => out(`${message}\n`))
  process.env.DATABASE_URL = pg.url
  return pg.stop
}
