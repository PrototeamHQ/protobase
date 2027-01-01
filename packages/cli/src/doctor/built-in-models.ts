import { configExports } from '@protobase/server/config-exports'
import type { ResourceModel } from '@protobase/schema'
import { configuredResourceModules, projectFrameworkResources } from '../config/project-built-ins'
import type { MergedConfig } from '../config/merge-config'
import type { Issue } from './check'

/**
 * The resources and views Protobase adds to an app by what its config enables, as the API serves them: the webhook ones
 * of `webhooks` and the workflow ones of `workflows`, then Failed jobs, Activity and Comments by what the app's resources use, Unsubscribes with `unsubscribe` and Mail feedback with `mailFeedback`. Doctor checks them as it checks
 * the app's own.
 */
export const builtInModels = (config: MergedConfig, models: ResourceModel[], senderVerification = false) => {
  const configured = configuredResourceModules(config).map(({ module }) => configExports(module))
  const moduleModels = configured.flatMap(({ resources }) => resources.map((resource) => resource.toModel()))
  const added = projectFrameworkResources(config, [...moduleModels, ...models], senderVerification)
  return {
    models: [...moduleModels, ...added.resources.map((resource) => resource.toModel())],
    views: [...configured.flatMap(({ views }) => views), ...added.views].map((view) => view.toModel()),
  }
}

/** A missing index on a built-in table: its fix is the next migration Protobase writes, not one by hand. */
export const builtInIndexIssues = (issues: Issue[]): Issue[] =>
  issues.map((issue) => ({ ...issue, suggestion: `write it as a migration with \`protobase migration\` (${issue.suggestion})` }))
