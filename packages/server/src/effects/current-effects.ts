import type { Db } from '@protobase/query'

/** What `effects.settled` reaches: the effects of the app this process serves. */
type RunningEffects = { settled: (db: Db, resource: string, key: string, timeoutMs?: number) => Promise<void> }

// On globalThis rather than in this module, so a dev server that loads the project's modules again still finds them.
const holder = globalThis as { [key: symbol]: RunningEffects | undefined }
const runningKey = Symbol.for('protobase.effects')

/** Makes these the effects `effects.settled` waits for: those of the app built last in this process. */
export const setRunningEffects = (effects: RunningEffects) => {
  holder[runningKey] = effects
}

/** A resource by its name, or the builder `resource(...)` returns. */
type ResourceRef = string | { toModel(): { name: string } }

/** The effects of the app this process serves. */
export const effects = {
  /**
   * Waits until the effects of the record of `key` have acted on every change it had when called, as an app's code
   * does before it goes on with what needs the outside object, such as a new app's DNS before anyone opens it. Awaits
   * the app's workers; throws when a change becomes a dead letter or `timeoutMs` (default 30 seconds) passes first.
   */
  settled: async (db: Db, resource: ResourceRef, key: string | number, options: { timeoutMs?: number } = {}) => {
    const running = holder[runningKey]
    if (!running) throw new Error('No app with effects is served by this process: effects.settled() waits for those of the app protobase dev or serve runs')
    return running.settled(db, typeof resource === 'string' ? resource : resource.toModel().name, String(key), options.timeoutMs)
  },
}
