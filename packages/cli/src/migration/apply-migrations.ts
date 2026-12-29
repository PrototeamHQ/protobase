import type { ISql, ReservedSql, Sql } from 'postgres'
import { forceSetting, recordTable } from '@protobase/server/internal/migrations'
import { adoptPublicRecord } from './adopt-public-record'
import { frameworkEntries, frameworkSplit } from './framework/framework-entries'
import { frameworkSteps, noSnapshot, refuseSnapshotBehind, type FrameworkTarget } from './framework/framework-steps'
import { executeMigration } from './record/execute-file'
import { fillRow } from './record/fill-row'
import { readMigrationDir, type DirMigration } from './record/migration-dir'
import { pendingIn, unfinishedIds } from './record/pending'
import { runAfter } from './record/run-after'
import { rotateLiveAccess } from './rotate-live-access'

// The key the presets' db/migrate.ts scripts took too, which older apps may still run, so this runner and theirs refuse
// to run while the other does.
export const lockKey = 7_311_946_202

// `applyReleaseSteps` runs each release step as `migrate` runs a file.
export { executeFile } from './record/execute-file'

/** What refuses a second run: waiting on the lock instead would deadlock with an index the first builds concurrently. */
export const lockTaken = 'Another run of `migrate` is applying migrations to this database: run it again once that one has ended'

/** The pending migrations in batches, each ending at one with an `.after.sql`, which runs once its batch commits. */
const batches = (pending: DirMigration[]) => {
  const all: DirMigration[][] = [[]]
  for (const migration of pending) {
    all.at(-1)!.push(migration)
    if (migration.after) all.push([])
  }
  return all.filter((batch) => batch.length > 0)
}

// The codes of a connection that is lost, closed by Postgres, the client or the network: nothing more can be sent on
// it, so no rollback or unlock is tried. Postgres ends the session's transaction and locks once it sees it gone.
const connectionLostCodes = ['57P01', '57P02', '57P03', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED', 'CONNECTION_ENDED', 'ECONNRESET', 'EPIPE']
const connectionLost = (error: unknown) => connectionLostCodes.includes((error as { code?: string }).code ?? '')

// A transaction on the reserved connection, which holds the session's lock: rolled back when `run` fails.
const transaction = async <T>(sql: ReservedSql, run: () => Promise<T>) => {
  await sql`begin`
  const result = await run().catch(async (error: unknown) => {
    if (!connectionLost(error)) await sql`rollback`
    throw error
  })
  await sql`commit`
  return result
}

const applyBatch = (tx: ReservedSql, batch: DirMigration[], out: (text: string) => void, force: boolean) =>
  transaction(tx, async () => {
    if (force) await tx`select set_config(${forceSetting}, 'true', true)`
    for (const migration of batch) {
      out(`applying ${migration.file}\n`)
      await executeMigration(tx, migration)
      // The framework's steps have no file to record by name; their row takes the indexes their after-statements build.
      if (!migration.framework) await tx`insert into migrations.applied (name) values (${migration.file}) on conflict (name) do nothing`
      await fillRow(tx, migration)
    }
  })

/** What finishes the row `id` a stopped run left unfinished: a migration's `.after.sql`, or the framework's statements its row holds. */
export const unfinishedAfter = async (sql: ISql, id: string, migrations: DirMigration[]) => {
  const after = migrations.find((candidate) => candidate.id === id)?.after
  if (after) return after
  const [row] = await sql.unsafe<{ after: string | null }[]>(`select to_jsonb(h) ->> 'after_sql' as after from ${recordTable} h where id = $1`, [id])
  return row?.after ? { file: "the framework's statements after its transaction", text: row.after } : undefined
}

// Finishes the `.after.sql` of each migration a stopped run left unfinished, in the order they were applied.
const finishUnfinished = async (sql: ReservedSql, ids: string[], migrations: DirMigration[], out: (text: string) => void) => {
  for (const id of ids) {
    const after = await unfinishedAfter(sql, id, migrations)
    if (!after) throw new Error(`The record of migrations has ${id} unfinished, and no migration of the folder with that id has an .after.sql to finish it`)
    out(`finishing ${after.file}\n`)
    await runAfter(sql, id, after.text)
  }
}

// Applies `migrations` in one transaction, then each `.after.sql` among them, in their order, once it commits.
const applyTogether = async (session: ReservedSql, migrations: DirMigration[], out: (text: string) => void, force: boolean) => {
  await applyBatch(session, migrations, out, force)
  for (const { id, after } of migrations) {
    if (!after) continue
    out(`running ${after.file}\n`)
    await runAfter(session, id!, after.text)
  }
}

// Applies `migrations` in their batches, each `.after.sql` once its batch commits.
const applyAll = async (session: ReservedSql, migrations: DirMigration[], out: (text: string) => void, force: boolean) => {
  for (const batch of batches(migrations)) await applyTogether(session, batch, out, force)
}

/** The framework's schema `migrate` brings the database to, with the version of Protobase that runs it. */
export type FrameworkRun = { target: FrameworkTarget; protobaseVersion: string }

/** The config whose live tokens `migrate` gives an access id (`rotateLiveAccess`): `config`, its code's SHA-256, unknown when undefined. */
export type AccessRun = { config?: string }

// Under the lock: the record made and read in a transaction, the unfinished migrations finished, then the pending ones
// with the framework's steps (`frameworkSteps`) after the last that states the framework's model (`frameworkSplit`):
// those steps and the files after that one in one transaction, each `.after.sql` among them once it commits; last,
// with `access`, the live tokens' access id in a transaction of its own.
const apply = async (session: ReservedSql, migrations: DirMigration[], out: (text: string) => void, force: boolean, framework: FrameworkRun | undefined, access: AccessRun | undefined) => {
  // From the snapshot alone, before what a stopped run left unfinished is finished.
  if (framework) refuseSnapshotBehind(framework.target, framework.protobaseVersion)
  const { pending, unfinished } = await transaction(session, async () => {
    const [record] = await session<{ fresh: boolean }[]>`select to_regclass('migrations.applied') is null as fresh`
    await session`create schema if not exists migrations`
    await session`create table if not exists migrations.applied (name text primary key, applied_at timestamptz not null default now())`
    if (record!.fresh) await adoptPublicRecord(session)
    return { pending: await pendingIn(session, migrations), unfinished: await unfinishedIds(session) }
  })
  await finishUnfinished(session, unfinished, migrations, out)
  // Without the framework's steps, or a snapshot to take them from, the files keep their batches, each rolled back as one.
  const split = framework?.target.snapshot ? frameworkSplit(pending) : 0
  await applyAll(session, pending.slice(0, split), out, force)
  const rest = pending.slice(split)
  const found = framework?.target.snapshot && (await frameworkSteps(session, framework.target, framework.protobaseVersion, rest.map(({ file, text }) => ({ name: file, text }))))
  const steps = found === 'unrecorded' ? undefined : found
  if (steps) {
    const { first, last } = frameworkEntries(steps)
    await applyTogether(session, [...first, ...rest, ...last], out, force)
  } else await applyAll(session, rest, out, force)
  const framed = steps ? `${pending.length > 0 ? ' and' : 'applied'} the framework's steps` : ''
  out(pending.length > 0 || steps ? `${pending.length > 0 ? `applied ${pending.length} migrations` : ''}${framed}\n` : 'the database is up to date\n')
  // Without a snapshot the files apply alone, and whether the config needs the framework's steps is found once they are.
  if (framework && !framework.target.snapshot && (await frameworkSteps(session, framework.target, framework.protobaseVersion)) === 'unrecorded') out(`${noSnapshot}\n`)
  if (access) await transaction(session, () => rotateLiveAccess(session, access.config, out))
  return pending.map(({ file }) => file)
}

/**
 * Applies the `*.sql` files of `dir` the database has not applied (`pendingIn`), in file name order, behind an
 * advisory lock it only tries, refusing while another run holds it. They apply in batches, one transaction each, so
 * when a file fails none of its batch is applied: a batch ends at a file with an `.after.sql`, whose statements then
 * run outside a transaction before the next batch, and set its row's `completed_at`; with the framework's steps, those
 * steps and the files from the last that states the framework's model on are one batch, each `.after.sql` among them
 * running once it commits. A file with a statement that cannot run in its transaction is refused as it runs, naming
 * its `.after.sql`, and a migration a stopped run left unfinished is finished first. The lock is released at the end, or with the connection when that is
 * lost. Run it before a new version serves, while nothing else writes. With `force`, each transaction sets
 * `protobase.force`, which lets a sign-in module turned on again bring back the rows its kept tables hold. With
 * `framework`, the framework's own steps the project's snapshot records go with them (see frameworkSteps and
 * frameworkEntries); with `access`, the live tokens get a new access id when the config code changed
 * (`rotateLiveAccess`). Returns the names of the files it applied.
 */
export const applyMigrations = async (sql: Sql, dir: string, out: (text: string) => void, { force = false, framework, access }: { force?: boolean; framework?: FrameworkRun; access?: AccessRun } = {}) => {
  const migrations = await readMigrationDir(dir)
  const session = await sql.reserve()
  try {
    const [lock] = await session<{ locked: boolean }[]>`select pg_try_advisory_lock(${lockKey}) as locked`
    if (!lock!.locked) throw new Error(lockTaken)
    const unlock = () => session`select pg_advisory_unlock(${lockKey})`
    const applied = await apply(session, migrations, out, force, framework, access).catch(async (error: unknown) => {
      if (!connectionLost(error)) await unlock()
      throw error
    })
    await unlock()
    return applied
  } finally {
    session.release()
  }
}
