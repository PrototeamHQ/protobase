import { modelHash, snapshotFile, type Snapshot } from './snapshot-file'
import { modelFiles, sharedNumbers, type MigrationFile } from './migration-files'

/**
 * What makes the snapshot disagree with the migration files, one line each: two files sharing a number, one of them
 * stating the framework's model, as after merging two branches that each wrote one, a snapshot that ends at a file
 * that is not the newest such file, or that comes after another one, or one whose model was edited since it was
 * written. None when they agree.
 */
export const inconsistencies = (snapshot: Snapshot | undefined, files: MigrationFile[]) => {
  const shared = sharedNumbers(files).map((same) => `${same.map(({ file }) => file).join(' and ')} share a number`)
  const newest = modelFiles(files).at(-1)
  if (!snapshot) return newest ? [...shared, `${newest.file} records the framework's schema, and the project has no ${snapshotFile}`] : shared
  const { id, file, after } = snapshot.endsAt
  // Without a file that records the framework's schema, such as once those an earlier Protobase wrote are deleted, the
  // snapshot is where the framework's schema stands, whichever file it ends at or comes after.
  const ends = !newest
    ? []
    : file
      ? newest.header.id === id ? [] : [`${snapshotFile} ends at ${file}, which is not the newest migration that records the framework's schema, ${newest.file}`]
      : // A snapshot written without a file names the newest one it comes after.
        newest.header.id === after
        ? []
        : [`${snapshotFile} was written before ${newest.file}, the newest migration that records the framework's schema`]
  const edited = modelHash(snapshot.model) === snapshot.modelHash ? [] : [`${snapshotFile}'s model does not match its modelHash: it was edited or merged by hand`]
  return [...shared, ...ends, ...edited]
}

/** How to resolve them once two branches each wrote a migration. */
export const resolveHint = `Take the other branch's ${snapshotFile}, and delete this branch's migrations that record the framework's schema, whether or not one shares a number with one of the other branch's, copying the statements of a custom one out first. Run \`protobase migration\` again, with the config as it was before a custom one renamed what it renames; then put its statements in a new one that \`protobase migration --custom <name> --record-config\` writes with the config as it is now, so it comes after the migrations that make what it changes.`

/** Refuses to go on while the snapshot disagrees with the files. */
export const refuseInconsistent = (snapshot: Snapshot | undefined, files: MigrationFile[]) => {
  const found = inconsistencies(snapshot, files)
  if (found.length > 0) throw new Error(`${found.join('; ')}. ${resolveHint}`)
}
