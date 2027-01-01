import { storeModel } from '@protobase/server/internal/migrations'
import { forgetMarker } from '../../modules/migration-history'
import { lastStepsOf } from './auth-difference'
import { organizationsNow, type AuthTarget } from './auth-target'
import { refuseInconsistent } from './consistency'
import { readMigrationFiles } from './migration-files'
import { readSnapshot, snapshotFile, writeSnapshot } from './snapshot-file'
import { writeMigrationFile } from './write-file'

export type CustomMigration = {
  projectDir: string
  dir: string
  name: string
  /** Record the config's auth store in the snapshot: the file makes the store match it, such as a rename. */
  recordConfig: boolean
  /** Write an empty `.after.sql` beside it too, for statements that cannot run in a transaction. */
  after?: boolean
  /** The app modules whose initialization this migration retires. */
  forget?: readonly string[]
  auth: AuthTarget | undefined
  protobaseVersion: string
  newId: () => string
}

const body = (recordConfig: boolean) =>
  [
    recordConfig
      ? `-- Written by hand; \`protobase migration --custom\` numbered it and made ${snapshotFile} end at it. \`protobase migrate\` applies it before the framework's own steps.`
      : "-- Written by hand; `protobase migration --custom` numbered it. `protobase migrate` applies it after the framework's tables and functions, which it can use, unless a pending migration that states the framework's model, such as an auth migration, comes after it: those come after that one. It runs before the framework's objects on the app's tables, which it cannot change in the same run.",
    ...(recordConfig
      ? ['-- It breaks older code, as a rename does: once it is applied, the version before refuses to start on the database, and rolling back to it is blocked.']
      : ['-- Say what it is among the lines above: `-- protobase:additive` once it only adds, which `protobase migration check` lints, or `-- protobase:breaks-older-code` when it takes from older code what it reads, such as a rename or a dropped column; the version before then refuses to start on the database, and rolling back to it is blocked.']),
    '-- Write its statements here, above the row that records it, which stays the last statement.',
    ...(recordConfig ? [`-- ${snapshotFile} records the auth store as the config names it now: make the store match it here, such as renaming what the config renamed.`] : []),
    '',
  ].join('\n')

const afterBody = [
  '-- Run by `protobase migrate` after the migration beside it commits, one statement at a time and outside a transaction,',
  '-- such as `create index concurrently if not exists ...`; each statement ends with a semicolon at the end of a line.',
  '-- The migration is complete once every statement here has run. An index left invalid by a run that stopped is dropped and built again.',
  '',
].join('\n')

/**
 * `protobase migration --custom <name>`: writes an empty numbered migration for the developer to fill, whose row in
 * the record keeps the framework's model as the database has it. With `recordConfig`, the snapshot takes the config's
 * auth store names, each module at the step it was, and ends at it: the file makes the store match them, before the
 * framework's steps run. Returns the file's path.
 */
export const writeCustomMigration = async ({ projectDir, dir, name, recordConfig, after, forget = [], auth, protobaseVersion, newId }: CustomMigration) => {
  const snapshot = await readSnapshot(projectDir)
  refuseInconsistent(snapshot, await readMigrationFiles(dir))
  const before = snapshot?.model.auth
  const model = recordConfig ? before && auth && storeModel(auth.names, lastStepsOf(before)) : before
  const decisions = forget.length && snapshot ? {
    ...snapshot.decisions,
    appModules: Object.fromEntries(Object.entries(snapshot.decisions.appModules ?? {}).filter(([key]) => !forget.includes(key))),
  } : undefined
  const draft = { previous: snapshot, auth: model, modules: snapshot?.model.modules, organizations: organizationsNow(auth), protobaseVersion, decisions }
  const markers = forgetMarker(forget)
  const content = { name, body: markers ? `${markers}\n${body(recordConfig)}` : body(recordConfig), kind: { custom: true, additive: false, breaksOlderCode: recordConfig }, additive: false, inherits: !recordConfig, inheritsModules: recordConfig, ...(after && { after: afterBody }) }
  const file = await writeMigrationFile(projectDir, dir, content, draft, newId())
  if (!recordConfig && snapshot && decisions) await writeSnapshot(projectDir, { ...snapshot, decisions })
  return file
}
