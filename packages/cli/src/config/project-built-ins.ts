import type { ResourceModel } from '@protobase/schema'
import { builtInResources, webhooksModule, workflowsModule } from '@protobase/server/config-exports'
import type { MergedConfig } from './merge-config'

/** The enabled configuration modules that the project passes to the server with its own exports. */
export const configuredResourceModules = (config: MergedConfig) => [
  ...(config.webhooks ? [{ module: webhooksModule(config.webhooks), label: 'protobase-webhooks' }] : []),
  ...(config.workflows ? [{ module: workflowsModule(config.workflows), label: 'protobase-workflows' }] : []),
]

/** The framework resources the server adds when the effective project enables their features. */
export const projectFrameworkResources = (config: MergedConfig, models: ResourceModel[]) =>
  builtInResources({
    models,
    jobs: Object.keys(config.jobs).length > 0,
    notifications: config.notifications !== undefined,
    unsubscribe: config.unsubscribe === true,
    mailFeedback: config.mailFeedback === true,
    ...(config.events && { events: config.events }),
  })
