import { configExports, consentRecordsSettings } from '@protobase/server/internal/project'
import { neededModules, runtimeModel, storeNames } from '@protobase/server/internal/migrations'
import { authTarget } from '../migration/snapshot/auth-target'
import type { BuiltProject } from './build-project'
import { mailFeedbackOn } from './mail-feedback-config'
import { builtInAssistantOn } from './built-in-assistant'
import { readOnlyQueriesOn } from './read-only-queries'
import type { MergedConfig } from './merge-config'
import { unsubscribeOn } from './unsubscribe-config'
import { userTablesOn } from './user-tables-config'
import { hasFunctions, projectJobs, projectNotifications, projectResources, projectWebhooks } from './project-parts'

// The schema modules an app needs (`neededModules`), from the app as it serves or from its config alone, which
// `protobase migration` reads without a database.

const models = (config: BuiltProject['config']) => {
  const { resources, views, formTemplates, formSources } = configExports(config)
  return { models: resources.map((resource) => resource.toModel()), views: views.map((view) => view.toModel()), forms: formTemplates.length + formSources.length > 0 }
}

/** The schema modules of the app `project` serves. */
export const builtModules = (project: BuiltProject) =>
  neededModules({
    ...models(project.config),
    jobs: project.jobs,
    signIn: Boolean(project.auth),
    openIdProvider: project.auth?.openIdProvider,
    ...(project.auth && { authStore: storeNames(project.auth) }),
    mailFeedback: project.mailFeedback,
    unsubscribe: Boolean(project.unsubscribe),
    webhooks: project.webhooks,
    workflows: project.workflows,
    notifications: project.notifications,
    status: project.status,
    calls: project.calls,
    realtime: project.realtime,
    events: project.events,
    userTables: project.userTables,
    readOnlyQueries: readOnlyQueriesOn(project.options ?? {}, process.env),
    assistant: builtInAssistantOn(project.options?.assistant, process.env),
    functions: Object.keys(project.functions ?? {}).length > 0,
    supabaseApi: Boolean(project.options?.supabaseApi),
    consentRecords: Boolean(project.auth?.consentRecords),
  })

/** The model the app `project` reads of its database's record of migrations (`runtimeModel`). */
export const builtRuntimeModel = (project: BuiltProject) => runtimeModel(project.auth, builtModules(project))

/** The schema modules of the app `config` makes, from the config alone. */
export const configModules = async (config: MergedConfig, env: Record<string, string | undefined> = process.env) => {
  const [resources, webhooks, notifications, auth] = await Promise.all([projectResources(config), projectWebhooks(config), projectNotifications(config), authTarget(config)])
  return neededModules({
    ...models(resources),
    jobs: projectJobs(config),
    signIn: Boolean(config.auth),
    openIdProvider: Boolean(config.auth && config.auth.openIdProvider),
    ...(auth && { authStore: auth.names }),
    mailFeedback: mailFeedbackOn(config),
    unsubscribe: unsubscribeOn(config),
    webhooks,
    workflows: config.workflows,
    notifications,
    status: config.status,
    calls: config.calls,
    realtime: config.realtime,
    events: config.events,
    userTables: userTablesOn(config),
    readOnlyQueries: readOnlyQueriesOn({ assistant: config.assistant, mcp: config.mcpEndpoint }, env),
    assistant: builtInAssistantOn(config.assistant, env),
    functions: hasFunctions(config),
    supabaseApi: Boolean(config.supabaseApi),
    consentRecords: Boolean(config.auth && consentRecordsSettings(config.auth, env)),
  })
}
