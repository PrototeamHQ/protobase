import type { ResourceModel } from '@protobase/schema'
import { moduleDifference } from '../schema-modules/module-difference'
import { neededModules } from '../schema-modules/needed-modules'
import { schemaModules, targetIds } from '../schema-modules/modules'
import type { EventsOptions } from './events-options'

/**
 * The change capture `models` need, as a migration writes it on a database without it: the change capture module, and
 * the history table when a resource has history, and with `events.stream` the schema change messages. The jobs schema it enqueues into is not
 * part of it (`jobsSchemaSql`), nor are the rollups and formulas of `models` (`computedSchemaSql`).
 */
export const captureSchemaSql = (models: readonly ResourceModel[], events?: EventsOptions) => {
  // This helper plans capture alone. Only full migrations have an auth store to install grants against.
  const captured = models.map((model) => model.recordGrants ? { ...model, recordGrants: undefined } : model)
  const targets = neededModules({ models: captured, views: [], jobs: [], signIn: false, ...(events && { events }) })
  return targetIds(targets)
    .filter((id) => id !== 'jobs' && id !== 'computed')
    .map((id) => moduleDifference(schemaModules[id], targets[id]!, undefined).sql!)
    .join('\n\n')
}
