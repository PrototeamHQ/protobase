import { moduleLinkWarnings } from '../modules/link-warnings'
import path from 'node:path'
import { configExports } from '@protobase/server/internal/project'
import { projectResources } from '../config/project-parts'
import { userTablesOn } from '../config/user-tables-config'
import { migrationsDir } from '../migration/migrate-project'
import { authCheck } from '../migration/snapshot/auth-check'
import { authTarget } from '../migration/snapshot/auth-target'
import { readMigrationFiles } from '../migration/snapshot/migration-files'
import { readSnapshot } from '../migration/snapshot/snapshot-file'
import type { Issue } from './check'
import { captureFileIssues } from './capture-files'
import { readMigrationSql } from './migration-sql'
import { formatIssue, loadDoctorProject, unplannedNotes, viewIssues } from './project'
import { frameNotes } from './frame-notes'
import { lookupReadModels } from './lookup-models'
import { readShapes } from './read-shapes'
import { relationIssues } from './relation-issues'
import { sharedTableIssues } from './shared-table-issues'
import { sortIssues } from './sort-issues'
import { checkServerBuild } from './startup'

/**
 * The checks `protobase doctor --without-database` makes from the project alone: relations, sorts and shared tables
 * against the config, the change capture of the app `serve` runs against the project's migrations and snapshot (`captureFileIssues`), the auth
 * store the snapshot records against the config's, as `protobase migration check` compares them (`authCheck`), and once
 * those pass, the server's build of the app (`checkServerBuild`), whose refusal ends the run with the server's message.
 * It lists the checks it skipped, which only a database answers.
 */
export const runDoctorWithoutDatabase = async (options: { configDir: string; projectDir: string }, out: (text: string) => void) => {
  const project = await loadDoctorProject(options.configDir, options.projectDir)
  const { config, source, builtIn } = project
  const models = [...builtIn.models, ...config.models]
  const read = lookupReadModels(models)
  const views = [...builtIn.views, ...config.views]
  const shapes = readShapes({ models: read, views, pages: config.pages })
  const served = configExports(await projectResources(source)).resources.map((resource) => resource.toModel())
  const snapshot = await readSnapshot(options.projectDir)
  const capture = captureFileIssues(served, source.events, (await readMigrationSql(options.projectDir)) ?? '', snapshot?.model.modules)
  const files = await readMigrationFiles(path.join(options.projectDir, migrationsDir))
  const auth = authCheck(snapshot, files, await authTarget(source)).map((message): Issue => ({ severity: 'error', resource: 'sign-in', message }))
  const issues = [...viewIssues(models, views), ...sharedTableIssues(config.models), ...models.flatMap((model, i) => [...relationIssues(model, models), ...sortIssues(read[i]!, shapes)]), ...capture.issues, ...auth]
  issues.push(...moduleLinkWarnings(source.appModules).map((message): Issue => ({ severity: 'warning', resource: 'modules', message })))
  for (const issue of issues) out(formatIssue(issue))
  for (const note of unplannedNotes(project, models)) out(note)
  for (const note of frameNotes(project)) out(note)
  const errors = issues.filter((i) => i.severity === 'error').length
  if (errors === 0) await checkServerBuild(await project.startupSource())
  const skipped = [
    'the tables, columns, types and keys of the resources, and the indexes their reads need',
    ...(userTablesOn(source) ? ['the tables users add'] : []),
    "the server's startup checks of the database's schemas, but for the change capture of the resources whose table a migration creates",
    ...(capture.unjudged.length > 0 ? [`the change capture of ${capture.unjudged.join(', ')}, whose table no migration creates`] : []),
  ]
  out(`Skipped without a database:\n${skipped.map((check) => `  ${check}\n`).join('')}`)
  const counted = builtIn.models.length > 0 ? `${config.models.length} resources and ${builtIn.models.length} built-in ones` : `${config.models.length} resources`
  out(`Checked ${counted}${errors === 0 ? ", and the server's build of the app," : ''} without a database: ${errors} errors, ${issues.length - errors} warnings.\n`)
  return { errors, warnings: issues.length - errors, issues, skipped }
}
