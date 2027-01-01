import { schemaModules, type ModuleTargets } from '@protobase/server/internal/migrations'
import { authCheck } from './auth-check'
import type { AuthTarget } from './auth-target'
import { inconsistencies } from './consistency'
import { lintFiles } from '../older-code/lint-files'
import { moduleSections } from './module-sections'
import { readMigrationFiles } from './migration-files'
import { readSnapshot } from './snapshot-file'

/**
 * `protobase migration check`, for CI: what keeps the migrations from matching the config, one line each, from the
 * files and the snapshot alone, writing nothing. The snapshot disagreeing with the files, a config change the
 * migrations lack, a schema module of `modules` they lack or have older, and a file that does not say, or says wrongly,
 * how it treats older code (`lintFiles`). None when they match.
 */
export const checkMigrations = async (projectDir: string, dir: string, auth: AuthTarget | undefined, modules: ModuleTargets) => {
  const snapshot = await readSnapshot(projectDir)
  const files = await readMigrationFiles(dir)
  const found = [...inconsistencies(snapshot, files), ...authCheck(snapshot, files, auth)]
  const sections = moduleSections(snapshot, modules).sections
  const label = ({ name }: (typeof sections)[number]) => schemaModules[name].label
  const unrecorded = sections.filter(({ name }) => !snapshot?.model.modules?.[name]).map(label)
  const behind = sections.filter(({ name }) => snapshot?.model.modules?.[name]).map(label)
  if (unrecorded.length > 0) found.push(`the migrations do not record ${unrecorded.join(' and ')}: run \`protobase migration\`, or \`protobase migration baseline\` against the database where a migration of an earlier version made it`)
  if (behind.length > 0) found.push(`the migrations lack what this version of Protobase writes of ${behind.join(' and ')}: run \`protobase migration\``)
  return [...found, ...(await lintFiles(files))]
}
