import type { Sql } from 'postgres'
import { targetIds } from '@protobase/server/internal/migrations'
import { unfinishedAfter, type FrameworkRun } from './apply-migrations'
import { frameworkEntries, frameworkSplit } from './framework/framework-entries'
import { frameworkSteps, noSnapshot, refuseSnapshotBehind } from './framework/framework-steps'
import type { DirMigration } from './record/migration-dir'
import { readMigrationDir } from './record/migration-dir'
import { pendingIn, unfinishedIds } from './record/pending'

// What `migrate` would do, read-only: the migrations of `dir` the database has not applied, the ids of those whose
// `.after.sql` has not finished with what finishes them, and the framework's steps where they go among the pending
// ones; `undefined` steps while a pending file that states the framework's model comes before them, or a migration is
// unfinished.
const pendingMigrations = async (sql: Sql, dir: string, framework: FrameworkRun | undefined) => {
  if (framework) refuseSnapshotBehind(framework.target, framework.protobaseVersion)
  const migrations = await readMigrationDir(dir)
  return sql.begin('read only', async (tx) => {
    const pending = await pendingIn(tx, migrations)
    const unfinished = await Promise.all((await unfinishedIds(tx)).map(async (id) => ({ id, after: await unfinishedAfter(tx, id, migrations) })))
    const split = framework?.target.snapshot ? frameworkSplit(pending) : 0
    // The steps are found on the database as `migrate` finds it, once what a stopped run left unfinished is finished,
    // without the trial of what they take from older code, which runs them on a connection of its own.
    const target = framework && { ...framework.target, contractions: undefined }
    // Without a snapshot the files apply alone, before anything is compared, so only a database with none pending is.
    const filesAlone = target && !target.snapshot && pending.length > 0
    const found = target && !filesAlone && split === 0 && unfinished.length === 0 ? await frameworkSteps(tx, target, framework.protobaseVersion) : undefined
    const unrecorded = found === 'unrecorded' || (filesAlone && targetIds(target.modules).length > 0)
    return { pending, unfinished, split, steps: found === 'unrecorded' ? undefined : found, unrecorded }
  })
}

const statements = ({ file, text }: DirMigration) => `-- ${file}\n${text.trimEnd()}\n\n`
const afterOf = ({ after }: DirMigration, committed: string) => (after ? `-- ${after.file}, outside a transaction once ${committed} commits\n${after.text.trimEnd()}\n\n` : '')

// A migration of its own batch, with its `.after.sql`, which runs once it commits.
const printed = (migration: DirMigration) => `${statements(migration)}${afterOf(migration, migration.file)}`

// Migrations that apply in one transaction: all their statements, then each `.after.sql`, which runs once it commits.
const printedTogether = (migrations: DirMigration[]) => `${migrations.map(statements).join('')}${migrations.map((migration) => afterOf(migration, 'their transaction')).join('')}`

/**
 * `protobase migrate --plan`: prints each `.after.sql` a stopped run left unfinished, then each migration of `dir`
 * that `migrate` would apply, in its order, under its name, with its SQL and its `.after.sql`, the framework's steps
 * among them: it applies and records nothing. The framework's steps that follow a pending file stating the framework's
 * model are found once it is applied, and so is the order of the files after it, so the plan names those instead.
 * Returns the names it would apply.
 */
export const planMigrations = async (sql: Sql, dir: string, out: (text: string) => void, framework?: FrameworkRun) => {
  const { pending, unfinished, split, steps, unrecorded } = await pendingMigrations(sql, dir, framework)
  for (const { id, after } of unfinished) out(after ? `-- ${after.file}, to finish\n${after.text.trimEnd()}\n\n` : `-- ${id} is unfinished, and no migration of the folder finishes it\n\n`)
  const { first, last } = steps ? frameworkEntries(steps) : { first: [], last: [] }
  // While the framework's steps are found only later, the files after where they go may share their transaction, which
  // runs each of their `.after.sql` once all of them commit, so they are planned then.
  const deferred = framework?.target.snapshot && (split > 0 || unfinished.length > 0) ? pending.slice(split) : []
  const later = deferred.length > 0 ? `, and with them the order of ${deferred.map(({ file }) => file).join(', ')}, which may share their transaction` : ''
  for (const migration of pending.slice(0, split)) out(printed(migration))
  if (framework && split > 0) out(`-- the framework's steps follow ${pending[split - 1]!.file}, and are found once it is applied${later}: run \`protobase migrate --plan\` again then\n\n`)
  else if (framework && unfinished.length > 0) out(`-- the framework's steps are found once the unfinished migrations are finished${later}: run \`protobase migrate --plan\` again then\n\n`)
  if (steps) out(printedTogether([...first, ...pending.slice(split), ...last]))
  else if (deferred.length === 0) for (const migration of pending.slice(split)) out(printed(migration))
  const finishing = unfinished.length > 0 ? `${unfinished.length} to finish; ` : ''
  const framed = steps ? " and the framework's steps" : ''
  out(pending.length > 0 || unfinished.length > 0 || steps ? `${finishing}${pending.length} migrations${framed} to apply; nothing was applied\n` : 'the database is up to date\n')
  if (unrecorded) out(`-- ${noSnapshot}\n`)
  return pending.map(({ file }) => file)
}
