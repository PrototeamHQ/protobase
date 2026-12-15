import type { NotificationSettingModel, ResourceModel } from '@protobase/schema'
import { matchErrors } from './view-related'
import { readable, typedErrors } from './view-typed-field'

// The reader finds their own setting by its author, which the server sets, so it is filterable rather than sendable
const authorErrors = (model: ResourceModel) => {
  if (model.author === undefined) return [`${model.name} has no .author(), so it cannot keep each reader's own setting`]
  return model.fields[model.author]?.filterable ? [] : [`"${model.author}" on ${model.name} is not filterable, so a reader's own setting cannot be found`]
}

// The reader's first change creates their setting with these fields and later ones change it, so the page sends them
const sentErrors = (model: ResourceModel, prop: string, name: string | undefined, checked: string[]) => {
  if (name === undefined || checked.length > 0) return checked
  return model.fields[name]!.readOnly || name === model.tenant || name === model.author ? [`${prop}: "${name}" is read-only on ${model.name}`] : []
}

/**
 * What is wrong with a conversation's `notifications` on the view of `resource`: a resource with an author, a relation
 * to the record, and a level of an enum, a boolean mute or both, each sendable; empty when it can be shown.
 */
export const notificationsErrors = (setting: NotificationSettingModel, resource: string, models: Record<string, ResourceModel>) => {
  const model = models[setting.resource]
  if (!model) return [`unknown resource "${setting.resource}"`]
  if (setting.level === undefined && setting.muted === undefined) return ['names neither a level nor muted, so there is nothing to set']
  return [
    ...authorErrors(model),
    ...sentErrors(model, 'field', setting.field, matchErrors(model, setting.field, resource).map((error) => `field: ${error}`)),
    ...sentErrors(model, 'level', setting.level, typedErrors(model, 'level', setting.level, ['enum'], 'its values are the levels offered, so it is an enum field')),
    ...sentErrors(model, 'muted', setting.muted, typedErrors(model, 'muted', setting.muted, ['boolean'], 'it mutes the record, so it is a boolean field')),
  ]
}

/** Whether a caller whose models hold only the fields they may read can read their own setting and every field it names. */
export const readsNotifications = (setting: NotificationSettingModel, models: Record<string, ResourceModel>) => {
  const model = models[setting.resource]
  if (model?.author === undefined) return false
  const named = [model.author, setting.field, setting.level, setting.muted].filter((name) => name !== undefined)
  return named.every((name) => readable(model, name))
}
