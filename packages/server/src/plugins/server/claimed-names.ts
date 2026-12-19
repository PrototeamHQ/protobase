import type { ResourceModel } from '@protobase/schema'

// The names server plugins add, each once beside the app's own, and the resources they add to.

/** Who holds each name of one kind, such as `the app` or a plugin's label. */
export type ClaimedNames = Map<string, string>

/** Takes `name` for `label`; one the app or an earlier plugin took stops startup, naming both. */
export const claim = (taken: ClaimedNames, kind: string, name: string, label: string) => {
  const holder = taken.get(name)
  if (holder !== undefined) throw new Error(`${label} adds the ${kind} "${name}", which ${holder} already has; rename one of them`)
  taken.set(name, label)
}

/** The model of `resource`, which a plugin adds `what` to; one the app does not have stops startup. */
export const pluggedResource = (models: ReadonlyMap<string, ResourceModel>, resource: string, label: string, what: string) => {
  const model = models.get(resource)
  if (!model) throw new Error(`${label} adds ${what} to the resource "${resource}", which the app does not have`)
  return model
}
