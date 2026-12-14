import path from 'node:path'
import { openProjectPostgres } from '../db/project-postgres'
import { postgresVersion } from '../postgres'

export type DevDatabase = {
  url: string
  /** The banner's line saying where the data lives; empty for a database of the user's. */
  line: string
  stop: () => void
}

/**
 * The database `protobase dev` serves: the URL in `envVar` when it is set; without one in DATABASE_URL, the project's
 * own PostgreSQL in .protobase/postgres, started for dev and stopped with it, unless a command using it still runs or it
 * was started outside protobase's commands. A variable named with --env must be set.
 */
export const devDatabase = async (envVar: string, projectDir: string, out: (text: string) => void): Promise<DevDatabase> => {
  const url = process.env[envVar]
  if (url) return { url, line: '', stop: () => undefined }
  if (envVar !== 'DATABASE_URL') throw new Error(`${envVar} is not set; add it to .env, or leave out --env to run the project's own PostgreSQL`)
  const pg = await openProjectPostgres(projectDir, (message) => out(`${message}\n`))
  const where = path.relative(projectDir, pg.dir)
  const how = { started: 'stopped with dev', shared: 'stopped once dev and the command that started it end', outside: 'already running, left running' }[pg.origin]
  return { url: pg.url, line: `  database ${where} (PostgreSQL ${postgresVersion.split('-')[0]} on port ${pg.port}, ${how})\n`, stop: pg.stop }
}
