import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { liveTokenKey } from '@protobase/server/internal'
import { devHost } from './loopback'
import { freePort } from './relay-process'
import { runService, startService, type ServiceProcess } from './service-process'

/** The publication protobase-changes follows, of every table, as it requires. */
export const changesPublication = 'protobase_changes'

/**
 * The changes service protobase dev runs: where its relay connects, with the key in `keyFile`. `stop` ends it and drops
 * its slot; `release` drops the slot of a service that ended by itself. Both answer whether the slot is gone.
 */
export type DevChanges = { relayUrl: string; keyFile: string; slot: string; stop: () => Promise<boolean>; release: () => Promise<boolean> }

/**
 * The replication slot of the dev database named `database`, one per database, as a slot belongs to one: the name as a
 * slot name allows, at most 40 characters of it, and the start of the name's sha256, so names that read alike there,
 * such as `app-a` and `app_a`, still get slots of their own. At most 63 characters, as Postgres allows.
 */
export const devSlot = (database: string) => {
  const digest = createHash('sha256').update(database).digest('hex').slice(0, 8)
  return `protobase_dev_${database.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40)}_${digest}`
}

// The base64url of the 32 bytes `key`, as protobase-changes reads a key file.
const keyText = (key: Uint8Array) => Buffer.from(key).toString('base64url')

const insufficientPrivilege = '42501'
const objectInUse = '55006'
const undefinedObject = '42704'

// What a database protobase dev cannot reach, such as one that stopped, fails with: postgres.js's own codes, the
// system's for a connection refused or cut off, and Postgres's connection exceptions (class 08) and shutdowns.
const unreachableCodes = new Set(['CONNECTION_CLOSED', 'CONNECTION_DESTROYED', 'CONNECTION_ENDED', 'CONNECT_TIMEOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENOTFOUND', 'EPIPE', 'ETIMEDOUT', '57P01', '57P02', '57P03'])
const unreachable = (code: string | undefined) => code !== undefined && (unreachableCodes.has(code) || code.startsWith('08'))

// From Postgres 18, the publication publishes stored generated columns: a live table logs its old rows whole, and Postgres
// refuses an update or delete of a table whose logged row holds a column the publication leaves out.
export const generatedColumns = (version: number) => (version >= 180000 ? ' with (publish_generated_columns = stored)' : '')

/**
 * Makes the database at `databaseUrl` ready to be followed: `wal_level = logical`, and the publication of every table,
 * which protobase dev creates when it is missing. Answers the slot to follow it through, named after the database the
 * URL reaches (`devSlot`), even through a URL that names none, or why it cannot be followed, such as while another
 * connection holds that slot.
 */
export const prepareChangesDatabase = async (databaseUrl: string): Promise<{ slot: string } | { unready: string }> => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  const prepare = async () => {
    const [setting] = await sql<{ level: string; database: string; version: number }[]>`select current_setting('wal_level') as level, current_database() as database, current_setting('server_version_num')::int as version`
    if (setting!.level !== 'logical') return { unready: `its wal_level is ${setting!.level}, not logical: set wal_level = logical and restart Postgres, such as with postgres -c wal_level=logical` }
    const slot = devSlot(setting!.database)
    const [held] = await sql<{ pid: number }[]>`select active_pid as pid from pg_replication_slots where slot_name = ${slot} and active`
    if (held) return { unready: `process ${held.pid} holds its replication slot ${slot}, such as one serving a changes service that ended until Postgres notices, or another protobase dev on it` }
    const [publication] = await sql<{ found: boolean }[]>`select exists (select from pg_publication where pubname = ${changesPublication}) as found`
    if (publication!.found) return { slot }
    const refused = await sql.unsafe(`create publication ${changesPublication} for all tables${generatedColumns(setting!.version)}`).then(
      () => false,
      (error: { code?: string }) => {
        if (error.code === insufficientPrivilege) return true
        throw error
      },
    )
    if (refused) return { unready: `its user may not create the publication ${changesPublication} for all tables, which takes a superuser: create it as one` }
    process.stdout.write(`protobase dev created the publication ${changesPublication} for all tables, which its changes service follows: Postgres now refuses an update or delete on a table without a primary key or replica identity\n`)
    return { slot }
  }
  return prepare().finally(() => sql.end())
}

// Drops the database's slot once its service let it go, so a dev database keeps no WAL for it while dev is stopped, and
// answers whether the slot is gone. A slot a connection still holds is left: one its service had when it was cut off
// stays held until Postgres notices, and the next start takes up a slot still there. A database out of reach leaves
// the slot too, for a later try.
const dropSlot = async (databaseUrl: string, slot: string) => {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  const drop = async () => {
    const [found] = await sql<{ active: boolean }[]>`select active from pg_replication_slots where slot_name = ${slot}`
    if (!found) return true
    if (found.active) return false
    return sql`select pg_drop_replication_slot(${slot})`.then(
      () => true,
      (error: { code?: string }) => {
        // Taken up, or dropped, since it was read.
        if (error.code === objectInUse) return false
        if (error.code === undefinedObject) return true
        throw error
      },
    )
  }
  return drop()
    .catch((error: { code?: string }) => {
      if (unreachable(error.code)) return false
      throw error
    })
    .finally(() => sql.end())
}

/**
 * Starts protobase-changes `binary` on a free port of the loopback, following the database at `databaseUrl` through
 * `slot` for the app the relay knows as `app`, after applying its schema there (`--migrate`, failing with `ServiceRunFailed` when it
 * cannot): its live token key is the one derived from `ticketKey`, as the app's, and its relay key is made anew. Its
 * files are in a folder of its own; `onExit` hears of a service that ends other than through `stop`, which also drops
 * its slot.
 */
export const startDevChanges = async (binary: string, { app, ticketKey, databaseUrl, slot }: { app: string; ticketKey: string; databaseUrl: string; slot: string }, onExit: (code: number | null) => void): Promise<DevChanges> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-changes-'))
  const [keyFile, relayKeyFile, configFile] = ['app.key', 'relay.key', 'changes.json'].map((name) => path.join(dir, name)) as [string, string, string]
  await writeFile(keyFile, keyText(await liveTokenKey(ticketKey)), { mode: 0o600 })
  await writeFile(relayKeyFile, keyText(randomBytes(32)), { mode: 0o600 })
  const port = await freePort()
  const config = { listen: `${devHost}:${port}`, apps: [{ name: app, database_url: databaseUrl, slot, publication: changesPublication, tail_transactions: 10_000, issuer: app, key_files: [keyFile], relay_key_files: [relayKeyFile] }] }
  await writeFile(configFile, JSON.stringify(config), { mode: 0o600 })
  await runService(binary, ['--config', configFile, '--migrate'], {}).catch(async (error: unknown) => {
    await rm(dir, { recursive: true, force: true })
    throw error
  })
  const service: ServiceProcess = await startService(binary, ['--config', configFile], {}, dir, onExit)
  const release = () => dropSlot(databaseUrl, slot)
  return {
    relayUrl: `ws://${devHost}:${port}/relay`,
    keyFile: relayKeyFile,
    slot,
    stop: async () => {
      await service.stop()
      return release()
    },
    release,
  }
}
