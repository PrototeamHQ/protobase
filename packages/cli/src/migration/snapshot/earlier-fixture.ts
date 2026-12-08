import type { ModuleTargets } from '@protobase/server/internal'
import { authMigrationTitle } from '../../auth/migration-file'
import { authDifference } from './auth-difference'
import { organizationsNow, type AuthTarget } from './auth-target'
import { frameworkChange } from './framework-change'
import { counterIds, migrationsOf } from './project-fixture'
import { readSnapshot, snapshotFile } from './snapshot-file'
import { writeMigrationFile } from './write-file'

/** The line the files of the framework's schema an earlier `protobase migration` wrote open with, under their header. */
export const earlierIntro = `-- Written by \`protobase migration\` from the config and ${snapshotFile}; applied with the project's other migrations.\n`

/**
 * `protobase migration` as a Protobase before it applied its own steps ran it, in `projectDir`: the framework's
 * schema the config needs written as the project's next numbered file, with its header and the row that states the
 * model, and the snapshot ending at it. Returns the file's path.
 */
export const earlierMigrate = async (projectDir: string, auth: AuthTarget | undefined, { newId = counterIds(), modules = {} as ModuleTargets } = {}) => {
  const snapshot = await readSnapshot(projectDir)
  const id = newId()
  const difference = authDifference(snapshot, auth, undefined, id)
  const change = frameworkChange({ before: snapshot, auth, modules, id, protobaseVersion: '1.0.0' })
  const sections = [...(difference.migration ? [{ name: 'auth', text: `-- ${authMigrationTitle}.\n${difference.migration.sql}\n` }] : []), ...(change ? [...change.tables, ...change.objects] : [])]
  if (sections.length === 0) throw new Error('Nothing differs')
  const content = { name: sections.map(({ name }) => name).join('_'), body: [earlierIntro, ...sections.map(({ text }) => text)].join('\n'), additive: (change?.breaks.length ?? 0) === 0 }
  const decisions = snapshot && { ...snapshot.decisions, modules: { ...snapshot.decisions.modules, kept: difference.kept } }
  const draft = { previous: snapshot, auth: difference.model, modules: change?.next.model.modules ?? snapshot?.model.modules, organizations: organizationsNow(auth), protobaseVersion: '1.0.0', ...(decisions && { decisions }) }
  return writeMigrationFile(projectDir, migrationsOf(projectDir), content, draft, id)
}
