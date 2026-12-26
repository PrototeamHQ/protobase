import { actionChecksOf, isCustomAction, parseCapability } from '@protobase/schema/internal'
import type { Registry } from './registry'

/** Finds the declaring resource of an app action and leaves built-in capabilities to their existing checks. */
export const actionCapabilityResource = (capability: string, origin: string, find?: Registry['find']) => {
  const { name, action } = parseCapability(capability)
  if (!isCustomAction(action)) return
  const model = find?.(name)?.model
  if (!model || !Object.hasOwn(model.actionCapabilities ?? {}, action)) {
    throw new Error(`Invalid capability "${capability}" in ${origin}: resource "${name}" does not declare action "${action}"`)
  }
  return model
}

/** Checks literal grants and action rules while building the app, before a request can evaluate them. */
export const checkActionCapabilities = (registry: Registry, definitions: Record<string, unknown> | undefined) => {
  for (const [role, grants] of Object.entries(definitions ?? {})) {
    if (!Array.isArray(grants)) continue
    for (const capability of grants) {
      if (typeof capability === 'string') actionCapabilityResource(capability, `role "${role}"`, registry.find)
    }
  }
  for (const { name, source } of registry.entries) {
    const rules = [source.accessRules, ...Object.values(source.fieldAccess())]
    for (const fn of rules.flatMap(Object.values)) {
      if (!fn) continue
      for (const capability of actionChecksOf(fn)) {
        const model = actionCapabilityResource(capability, `an access rule of "${name}"`, registry.find)
        if (model && model.name !== name) {
          throw new Error(`An access rule of "${name}" uses "${capability}": action rules must use an action of their own resource`)
        }
      }
    }
  }
}
