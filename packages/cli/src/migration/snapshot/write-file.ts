import { mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { nextMigrationName } from '../../auth/migration-file'
import { recordBlock, sqlHash } from '../record/record-block'
import { afterFileOf } from '../record/after-file'
import { headerText, type Header } from './header'
import { nextSnapshot, snapshotHeader, type OrganizationsNow } from './next-snapshot'
import { writeSnapshot, type Snapshot } from './snapshot-file'

/**
 * What a migration Protobase writes holds, under its header. `additive`: whether older code still runs on the database
 * once it is applied; a hand-written one leaves it, and its hash, to `migrate`, which reads them from the finished text.
 * `after`: the text of an `.after.sql` written beside it, which the file then waits on to be complete. `inherits`: its
 * row takes the framework's model from the newest row of the database's record, as a file that changes none of it.
 */
/**
 * A migration Protobase writes: `inherits` when its row takes the whole model from the database's newest row, as a
 * hand-written file does; `inheritsModules` when it takes the schema modules alone from it, as a file that changes the
 * auth store alone does, whose snapshot records modules the framework's steps after it make.
 */
export type FileContent = { name: string; body: string; kind?: Pick<Header, 'custom' | 'additive' | 'breaksOlderCode'>; additive: boolean; after?: string; inherits?: boolean; inheritsModules?: boolean }

/**
 * The next snapshot, but for the migration it ends at, which `writeMigrationFile` names. `decisions`: those it goes on
 * from in place of the previous snapshot's, as a baseline reads them from the database.
 */
export type SnapshotDraft = { previous: Snapshot | undefined; auth: Snapshot['model']['auth']; modules: Snapshot['model']['modules']; organizations: OrganizationsNow; protobaseVersion: string; decisions?: Snapshot['decisions'] }

/**
 * Writes `content` as the next numbered migration of `dir`, starting with its header and `id` and ending with the row
 * that records it (`recordBlock`), then rewrites the project's snapshot to end at it, unless its row `inherits` the
 * model. Returns the file's path.
 */
export const writeMigrationFile = async (projectDir: string, dir: string, content: FileContent, draft: SnapshotDraft, id: string) => {
  await mkdir(dir, { recursive: true })
  const file = nextMigrationName(await readdir(dir), content.name)
  const snapshot = nextSnapshot(draft.decisions ?? draft.previous?.decisions, draft.auth, draft.modules, draft.organizations, { file, id }, draft.protobaseVersion)
  const text = `${headerText(snapshotHeader(snapshot, content.kind))}\n${content.body}\n`
  const custom = content.kind?.custom ?? false
  const row = {
    id,
    number: Number(file.split('_')[0]),
    name: file.replace(/\.sql$/, ''),
    protobaseVersion: snapshot.protobaseVersion,
    model: content.inherits ? ('inherited' as const) : { model: snapshot.model, modelHash: snapshot.modelHash, physical: snapshot.physical },
    ...(!content.inherits && { decisions: snapshot.decisions }),
    ...(content.inheritsModules && { inheritsModules: true }),
    additive: custom ? null : content.additive,
    completed: content.after === undefined,
  }
  await writeFile(path.join(dir, file), `${text}${recordBlock(row, custom ? null : sqlHash(text))}`, { flag: 'wx' })
  if (content.after !== undefined) await writeFile(path.join(dir, afterFileOf(file)), content.after, { flag: 'wx' })
  if (!content.inherits) await writeSnapshot(projectDir, snapshot)
  return path.join(dir, file)
}

/** Writes `body` as the next numbered migration of `dir`, a migration of the app's own, with no header. Returns its path. */
export const writeAppMigration = async (dir: string, name: string, body: string) => {
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, nextMigrationName(await readdir(dir), name))
  await writeFile(file, `${body.trimEnd()}\n`, { flag: 'wx' })
  return file
}
