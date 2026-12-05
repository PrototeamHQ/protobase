import type { SignedOff } from '@protobase/server/internal'
import type { MigrationFile } from '../snapshot/migration-files'

/**
 * The migration with id `id`, by its id and its name as `migrations.history` records it: the file among `files` that
 * has it, or else the framework's steps `migrate` applied under that id, which no file holds.
 */
export const signedOffFile = (files: readonly MigrationFile[], id: string): SignedOff => {
  const found = files.find(({ header }) => header?.id === id)
  return { id, name: found ? found.file.replace(/\.sql$/, '') : `the framework's steps ${id}` }
}

/** The hours a sign-off waits, from `--hours`: a whole number, at least 1. */
export const signOffHours = (value: string) => {
  const hours = Number(value)
  if (!Number.isInteger(hours) || hours < 1) throw new Error(`--hours takes a whole number of hours, at least 1, not "${value}"`)
  return hours
}
