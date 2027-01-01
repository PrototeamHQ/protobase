import type { ResourceModel } from '@protobase/schema'
import { builtInResources, webhooksModule, workflowsModule } from '@protobase/server/config-exports'
import type { MergedConfig } from './merge-config'

/** The enabled configuration modules that the project passes to the server with its own exports. */
export const configuredResourceModules = (config: MergedConfig) => [
  ...(config.webhooks ? [{ module: webhooksModule(config.webhooks), label: 'protobase-webhooks' }] : []),
  ...(config.workflows ? [{ module: workflowsModule(config.workflows), label: 'protobase-workflows' }] : []),
]

/** The framework resources the server adds when the effective project enables their features. */
export const projectFrameworkResources = (config: MergedConfig, models: ResourceModel[], senderVerification: boolean) =>
  builtInResources({
    models,
    jobs: Object.values(config.jobs),
    notifications: config.notifications,
    workflows: config.workflows,
    webhooks: config.webhooks,
    realtime: config.realtime,
    openIdProvider: Boolean(config.auth && config.auth.openIdProvider),
    senderVerification,
    unsubscribe: config.unsubscribe === true,
    mailFeedback: config.mailFeedback === true,
    ...(config.events && { events: config.events }),
  })
