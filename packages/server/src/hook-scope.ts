import type { ResourceModel } from '@protobase/schema'
import type { PipelineHook } from './types'

/**
 * A pipeline hook that says which resources it acts on, so a write of any other resource needs no transaction it could
 * work in and goes to the database as one batch (`oneBatchWrite`). A hook that says nothing, such as an app's own
 * `writeHooks`, acts on every resource.
 */
export type ScopedHook = PipelineHook & { appliesTo?: (resource: ResourceModel) => boolean }

/** `hook`, acting only on writes of a resource `applies` accepts. */
export const scopedHook = (applies: (resource: ResourceModel) => boolean, hook: PipelineHook): ScopedHook => Object.assign(hook, { appliesTo: applies })

/** `hook`, acting only on writes of the resources named. */
export const forResources = (names: readonly string[], hook: PipelineHook) => scopedHook((resource) => names.includes(resource.name), hook)

/** Whether any of `hooks` acts on a write of `resource`. */
export const anyHookApplies = (hooks: readonly ScopedHook[], resource: ResourceModel) => hooks.some((hook) => !hook.appliesTo || hook.appliesTo(resource))
