import path from 'node:path'
import { snapshotFile } from './snapshot/snapshot-file'

/** Where to read how to add sign-in to a project that has none. */
export const signInGuide = 'https://docs.protobase.net/guides/existing-database/'

/**
 * What `protobase migration` prints: what it wrote, relative to `cwd`, the snapshot, the auth store's migration and the
 * app's own migration, or
 * that the snapshot and the migrations already make what the config needs. Without a database (`compared` false),
 * the features besides the auth store and the schema modules, which the snapshot holds, were not compared. A config
 * with sign-in off (`auth: false`) has no auth store, so the snapshot being current says nothing about it.
 */
export const migrationSummary = ({ snapshot, authFile, file }: { snapshot: string | undefined; authFile?: string | undefined; file: string | undefined }, cwd: string, { hasAuth, compared }: { hasAuth: boolean; compared: boolean }) => {
  const written = [
    ...(snapshot ? [`wrote ${path.relative(cwd, snapshot)}: \`protobase migrate\` applies the framework's own steps it records\n`] : []),
    ...[authFile, file].flatMap((written) => (written ? [`wrote ${path.relative(cwd, written)}: \`protobase migrate\` applies it with the project's migrations\n`] : [])),
  ]
  const nothing = written.length > 0 ? '' : `${snapshotFile} and the migrations make what the config needs; nothing to write\n`
  const database = compared ? '' : 'DATABASE_URL is not set, so only the auth store and the schema modules were compared, with the snapshot: set it to compare the other features with the database\n'
  const signIn = hasAuth ? '' : `sign-in is off, so nothing was written for it: see ${signInGuide}\n`
  return `${written.join('')}${nothing}${database}${signIn}`
}
