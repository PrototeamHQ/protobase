import type { ResourceModel } from '@protobase/schema'

/**
 * The model that filters of access rules and roles are checked against: they are trusted, so they may use columns that
 * are neither filterable nor readable, except an encrypted field, whose ciphertext a filter would compare as if it were
 * the value.
 */
export const trusted = (model: ResourceModel): ResourceModel => ({
  ...model,
  fields: Object.fromEntries(Object.entries(model.fields).map(([name, field]) => [name, { ...field, filterable: !field.encrypted }])),
})
