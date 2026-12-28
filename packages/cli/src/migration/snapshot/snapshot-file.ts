import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ModuleSettings } from '@protobase/config'
import type { DefaultOrganization } from '@protobase/server'
import { modelHash as recordModelHash, type ArchivedModule, type KeptModule, type ModulesModel, type StoreModel } from '@protobase/server/internal'

// `protobase.snapshot.json`: the framework's schema the project's database is brought to, which `protobase migration`
// compares with what the config and this version of Protobase would make and rewrites, so the change shows in review,
// and which `protobase migrate` brings the database to, with the framework's own steps.

export const snapshotFile = 'protobase.snapshot.json'

/** A module turned off whose tables and rows the database keeps: the last step it had, and its tables' names then. */
export type { ArchivedModule, KeptModule }

/** The format this version of Protobase reads and writes; `protobase migration up` upgrades an older one. */
export const snapshotFormat = 1

export type Snapshot = {
  format: number
  /** The version of Protobase that wrote it. */
  protobaseVersion: string
  /**
   * The change it ends at, by id: the row of the record `migrate` inserts once it brought the database to it; with
   * `file`, the migration that states it, such as a `--custom --record-config` file; without, the id of the newest
   * such migration it comes after (`after`), if any.
   */
  endsAt: { id: string; file?: string; after?: string }
  /** The SHA-256 of `model` as written, which a hand-merged snapshot no longer matches. */
  modelHash: string
  /**
   * What the runtime reads, by part: the auth store when sign-in is on, and each schema module the migrations made, by
   * module, which stays once the config no longer needs it.
   */
  model: { auth?: StoreModel; modules?: ModulesModel }
  /** What the migrations decided that the model does not show. */
  decisions: {
    /**
     * The modules kept once turned off, each at the last step it had then, with the choice that awaits the sign-off
     * when it is archive or delete; and those `protobase migration contract` archived, until `delete` drops them.
     */
    modules: { kept: KeptModule[]; archived: ArchivedModule[] }
    /**
     * Whether organizations were ever on, and the organization that stands in while they are off, as the config's
     * `organizations.default` gave it; `null` before it did.
     */
    organizations: { everOn: boolean; defaultOrganization: DefaultOrganization | null }
    /** The relations of the store Protobase did not make, such as a user view over another system's users, which no step alters; none when absent. */
    external?: string[]
    /** The app modules initialized by its migrations, keyed by package/module-id, including disabled ones. */
    appModules?: Record<string, { version: string; installation?: string; settings: ModuleSettings }>
  }
  /** Every name the migrations make, by part. */
  physical: { auth?: string[] }
}

/** The model's hash, as the record of migrations and the server's startup compare it. */
export const modelHash = (model: Snapshot['model']) => recordModelHash(model)

/** The file's text: two-space JSON and a final newline, so the same snapshot is the same bytes. */
export const snapshotText = (snapshot: Snapshot) => `${JSON.stringify(snapshot, null, 2)}\n`

/**
 * How to resolve a conflict in the snapshot: the other branch's is kept and this branch's changes are recorded again
 * on top of it, its migrations that state the framework's model deleted, a hand-written one's statements kept in a new
 * one written after the migrations that make what it changes, so both apply, in one order.
 */
export const conflictHint = `take the other branch's ${snapshotFile}, delete this branch's migrations that record the framework's schema, copying the statements of a custom one out first, and run \`protobase migration\` again with the config as it was before a custom one renamed what it renames; then put its statements in a new one that \`protobase migration --custom <name> --record-config\` writes with the config as it is now`

/** The snapshot's JSON as it stands, of any format; `undefined` when the project has none. */
export const readSnapshotJson = async (projectDir: string): Promise<{ format: number } | undefined> => {
  const file = path.join(projectDir, snapshotFile)
  if (!existsSync(file)) return
  const text = await readFile(file, 'utf8')
  if (/^(<{7}|>{7}|={7})/m.test(text)) {
    throw new Error(`${snapshotFile} has a merge conflict: ${conflictHint}`)
  }
  return JSON.parse(text) as { format: number }
}

/** Refuses a format other than this version's: a newer one needs a newer Protobase, an older one `migration up`. */
export const checkFormat = (format: number) => {
  if (format > snapshotFormat) throw new Error(`${snapshotFile} is format ${format}, which a newer Protobase wrote; this one reads format ${snapshotFormat}: upgrade Protobase`)
  if (format < snapshotFormat) throw new Error(`${snapshotFile} is format ${format}; this Protobase reads format ${snapshotFormat}: run \`protobase migration up\``)
}

/** Refuses kept modules recorded without their step and tables, which `protobase migration baseline` writes again. */
const checkKept = (snapshot: Snapshot) => {
  const named = snapshot.decisions.modules.kept.filter((kept) => typeof kept !== 'object' || kept === null || typeof kept.step !== 'number' || typeof kept.tables !== 'object')
  if (named.length === 0) return
  throw new Error(`${snapshotFile} keeps ${named.map(String).join(', ')} without the step and tables it had: start the snapshot again with \`protobase migration baseline\``)
}

/** The project's snapshot; `undefined` when it has none. */
export const readSnapshot = async (projectDir: string): Promise<Snapshot | undefined> => {
  const json = await readSnapshotJson(projectDir)
  if (!json) return
  checkFormat(json.format)
  const snapshot = json as Snapshot
  checkKept(snapshot)
  for (const [key, entry] of Object.entries(snapshot.decisions.appModules ?? {})) {
    if (!entry?.settings || typeof entry.settings !== 'object' || Array.isArray(entry.settings)) {
      throw new Error(`${snapshotFile} records module ${key} in an obsolete pre-release format without module settings. Regenerate the snapshot for this version of Protobase.`)
    }
  }
  return snapshot
}

export const writeSnapshot = (projectDir: string, snapshot: Snapshot) => writeFile(path.join(projectDir, snapshotFile), snapshotText(snapshot))

export const removeSnapshot = (projectDir: string) => rm(path.join(projectDir, snapshotFile))
