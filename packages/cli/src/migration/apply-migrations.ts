import postgres, { type ISql, type ReservedSql, type Sql } from 'postgres'
import { forceSetting, recordTable } from '@protobase/server/internal'
import { adoptPublicRecord } from './adopt-public-record'
import { frameworkEntries, frameworkSplit } from './framework/framework-entries'
import { frameworkSteps, noSnapshot, refuseSnapshotBehind, type FrameworkTarget } from './framework/framework-steps'
import { afterFileOf } from './record/after-file'
import { fillRow } from './record/fill-row'
import { readMigrationDir, type DirMigration } from './record/migration-dir'
import { pendingIn, unfinishedIds } from './record/pending'
import { runAfter } from './record/run-after'
import { transactionControl } from './record/transaction-control'

// The key the presets' db/migrate.ts scripts took too, which older apps may still run, so this runner and theirs refuse
// to run while the other does.
export const lockKey = 7_311_946_202

// Each file runs as the text of a PL/pgSQL EXECUTE, passed as a setting so it needs no quoting: Postgres refuses
// BEGIN, COMMIT, ROLLBACK, SAVEPOINT and a committing DO or procedure there, and statements that cannot run in a
// transaction, so no file ends the transaction early.
export const executeFile = "do $migration$ begin execute current_setting('migrations.file'); end $migration$"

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

// Postgres's codes for a statement that ends the transaction from a DO block or procedure (2D000) and for one that
// cannot run in a transaction (25001), such as `create index concurrently`.
const outsideTransactionCodes = ['2D000', '25001']

// Runs `migration`'s file in `tx`, saying which file needs an `.after.sql` when a statement cannot run in a transaction.
const executeMigration = async (tx: ReservedSql, migration: DirMigration) => {
  await tx`select set_config('migrations.file', ${migration.text}, true)`
  await tx.unsafe(executeFile).catch((error: unknown) => {
    if (!(error instanceof postgres.PostgresError) || !outsideTransactionCodes.includes(error.code)) throw error
    throw new Error(`${migration.file} has a statement that cannot run inside \`migrate\`'s transaction, which every file runs in: put it in ${afterFileOf(migration.file)}, which runs once the transaction commits`, { cause: error })
  })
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

/** Refuses, before anything is applied, a pending file that would begin, end or split the transaction it runs in. */
export const refuseTransactionControl = (pending: DirMigration[]) => {
  for (const { file, text } of pending) {
    const refusal = transactionControl(file, text)
    if (refusal) throw new Error(refusal)
  }
}

/** The framework's schema `migrate` brings the database to, with the version of Protobase that runs it. */
export type FrameworkRun = { target: FrameworkTarget; protobaseVersion: string }

// Under the lock: the record made and read in a transaction, the unfinished migrations finished, then the pending ones
// with the framework's steps (`frameworkSteps`) after the last that states the framework's model (`frameworkSplit`):
// those steps and the files after that one in one transaction, each `.after.sql` among them once it commits.
const apply = async (session: ReservedSql, migrations: DirMigration[], out: (text: string) => void, force: boolean, framework: FrameworkRun | undefined) => {
  // From the snapshot alone, before what a stopped run left unfinished is finished.
  if (framework) refuseSnapshotBehind(framework.target, framework.protobaseVersion)
  const { pending, unfinished } = await transaction(session, async () => {
    const [record] = await session<{ fresh: boolean }[]>`select to_regclass('migrations.applied') is null as fresh`
    await session`create schema if not exists migrations`
    await session`create table if not exists migrations.applied (name text primary key, applied_at timestamptz not null default now())`
    if (record!.fresh) await adoptPublicRecord(session)
    return { pending: await pendingIn(session, migrations), unfinished: await unfinishedIds(session) }
  })
  refuseTransactionControl(pending)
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
  return pending.map(({ file }) => file)
}

/**
 * Applies the `*.sql` files of `dir` the database has not applied (`pendingIn`), in file name order, behind an
 * advisory lock it only tries, refusing while another run holds it. They apply in batches, one transaction each, so
 * when a file fails none of its batch is applied: a batch ends at a file with an `.after.sql`, whose statements then
 * run outside a transaction before the next batch, and set its row's `completed_at`; with the framework's steps, those
 * steps and the files from the last that states the framework's model on are one batch, each `.after.sql` among them
 * running once it commits. A file that begins, ends or splits its transaction is refused first, and a migration a
 * stopped run left unfinished is finished first. The lock is released at the end, or with the connection when that is
 * lost. Run it before a new version serves, while nothing else writes. With `force`, each transaction sets
 * `protobase.force`, which lets a sign-in module turned on again bring back the rows its kept tables hold. With
 * `framework`, the framework's own steps the project's snapshot records go with them (see frameworkSteps and
 * frameworkEntries). Returns the names of the
 * files it applied.
 */
export const applyMigrations = async (sql: Sql, dir: string, out: (text: string) => void, { force = false, framework }: { force?: boolean; framework?: FrameworkRun } = {}) => {
  const migrations = await readMigrationDir(dir)
  const session = await sql.reserve()
  try {
    const [lock] = await session<{ locked: boolean }[]>`select pg_try_advisory_lock(${lockKey}) as locked`
    if (!lock!.locked) throw new Error(lockTaken)
    const unlock = () => session`select pg_advisory_unlock(${lockKey})`
    const applied = await apply(session, migrations, out, force, framework).catch(async (error: unknown) => {
      if (!connectionLost(error)) await unlock()
      throw error
    })
    await unlock()
    return applied
  } finally {
    session.release()
  }
}
