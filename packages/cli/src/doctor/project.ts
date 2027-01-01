import { senderVerificationOn } from '../config/project-verifiers'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { checkViewQueries } from '@protobase/server/internal/project'
import { projectResources } from '../config/project-parts'
import { loadSourceConfig } from '../config/source-config'
import { requireRecordedSettings } from '../modules/settings'
import { importWithCliPackages } from '../project/import-with-cli-packages'
import { dataModels } from '../project/load-data-config'
import { builtInModels } from './built-in-models'
import type { Issue } from './check'
import { unplannedBlocks } from './page-shapes'
import { checkResourceCount } from './resource-count'

/**
 * The config doctor checks, from `configDir`, the project's protobase.config.ts, and the resources Protobase adds by
 * them, loaded with the packages the served app gets.
 */
export const loadDoctorProject = async (configDir: string, projectDir: string) => {
  const conventional = configDir === path.join(projectDir, 'config')
  const options = { command: 'tool', readOnly: true, importModules: importWithCliPackages(projectDir) } as const
  const source = await loadSourceConfig(projectDir, { ...options, configDir })
  requireRecordedSettings(source.moduleSelections)
  if (!(conventional && source.appModules?.length) && !existsSync(path.join(configDir, 'index.ts'))) {
    throw new Error(`No config in ${configDir}: write it with \`protobase scaffold\`, or pass --config <dir>`)
  }
  const config = dataModels(await projectResources(source, { builtIn: false }))
  checkResourceCount(config.models.length, source.resources, `${configDir}/index.ts`)
  const startupSource = () => conventional ? Promise.resolve(source) : loadSourceConfig(projectDir, options)
  return { config, source, builtIn: builtInModels(source, config.models, await senderVerificationOn(source)), startupSource }
}

/** Problems in a view's queries, included with doctor's other findings. */
export const viewIssues = (models: ResourceModel[], views: ViewModel[]): Issue[] => {
  try {
    checkViewQueries(models, views)
    return []
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return [{ severity: 'error', resource: 'views', message: error.message }]
  }
}

export type DoctorProject = Awaited<ReturnType<typeof loadDoctorProject>>

export const formatIssue = (issue: Issue) =>
  `  ${issue.severity.padEnd(7)} ${issue.resource}: ${issue.message}${issue.suggestion ? `\n          fix: ${issue.suggestion}` : ''}\n`

/** Each custom component of a page that declares no reads, as a note doctor does not count. */
export const unplannedNotes = ({ config }: DoctorProject, models: DoctorProject['config']['models']) => {
  const byName = Object.fromEntries(models.map((model) => [model.name, model]))
  return config.pages.flatMap((page) => unplannedBlocks(page, byName)).map((block) => `  note    ${block} declares no reads, so it is outside the page's read plan and reads whatever it reads once it draws\n`)
}
