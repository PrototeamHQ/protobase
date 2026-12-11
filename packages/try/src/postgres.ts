// The app's own Postgres, the one `protobase dev` runs without a DATABASE_URL (@protobase/cli/postgres): its Windows
// binaries installed once into the home folder, and a data folder there that the launcher starts and stops.
import path from 'node:path'
import { hasCluster, installPostgres as install, postgresVersion, startPostgres as start, type PostgresServer } from '@protobase/cli/postgres'

export { databaseUrl, stopPostgres } from '@protobase/cli/postgres'

export type Postgres = PostgresServer

export const postgresIn = (home: string, password: string, port: number): Postgres => ({
  bin: path.join(home, `postgres-${postgresVersion}`, 'bin'),
  data: path.join(home, 'data', 'postgres'),
  log: path.join(home, 'data', 'postgres.log'),
  user: 'protobase',
  password,
  port,
})

export const installPostgres = async (pg: Postgres) => {
  await install(path.dirname(pg.bin), { onDownload: (message) => console.log(message) })
}

/** Creates the data folder on the first run and starts the server, or keeps the one already running there. */
export const startPostgres = (pg: Postgres) => {
  if (!hasCluster(pg.data)) console.log('Creating the database...')
  start(pg)
}
