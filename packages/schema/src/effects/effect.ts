import type { InferRecord } from '../resource-types'
import type { Effect, EffectChange, EffectContext, EffectResult } from './effect-types'

/** What every effect declares beside its code. */
export type EffectOptions<R> = {
  /** Its name across the app: letters, digits and `_`, starting with a letter, as `protobase effects rerun` takes it. */
  name: string
  /** The fields whose change runs it on an update; an insert and a delete always do. */
  on: readonly (keyof R & string)[]
  /**
   * A filter on the record, as an event's `when` takes it: the record owns the outside object only while it holds, so
   * it turning true is a create and turning false a delete.
   */
  when?: string
  /** Tries of one change before it becomes a dead letter; default 10. */
  maxAttempts?: number
}

/** An effect that takes a batch of changes, as `effect()` builds it. */
export type EffectSpec<R> = EffectOptions<R> & {
  /** Brings the outside objects in step with a batch of changes, and gives one result per change, in their order. */
  run: (changes: EffectChange<R>[], context: EffectContext) => Promise<EffectResult[]>
}

/** An effect that takes one change at a time, as `effect.each()` builds it: a handler per kind of change. */
export type EachSpec<R> = EffectOptions<R> & {
  /** Makes the outside object of a record that came to own one, and returns its handle to write back. */
  create?: (change: EffectChange<R> & { after: R }, context: EffectContext) => unknown
  /** Changes the outside object after an update of a field in `on`; without it, `delete` then `create` run. */
  update?: (change: EffectChange<R> & { before: R; after: R }, context: EffectContext) => unknown
  /** Removes the outside object of a record that no longer owns it; its handle is cleared. */
  delete?: (change: EffectChange<R> & { before: R }, context: EffectContext) => unknown
}

/** A resource builder, whose `$fields` carries its record's type. */
export type EffectResource = {
  /** The builder's fields, as a type only. */
  readonly $fields: unknown
}

/** The record an effect of `Res` acts on, or any record when no resource is given. */
export type EffectRecord<Res extends EffectResource> = unknown extends Res['$fields'] ? Record<string, any> : InferRecord<Res>

const namePattern = /^[A-Za-z][A-Za-z0-9_]*$/

const checked = (options: EffectOptions<Record<string, unknown>>) => {
  if (!namePattern.test(options.name)) throw new Error(`Effect "${options.name}": its name may only hold letters, digits and "_", starting with a letter`)
  if (options.on.length === 0) throw new Error(`Effect "${options.name}": \`on\` names no field`)
  const { maxAttempts } = options
  if (maxAttempts !== undefined && (!Number.isInteger(maxAttempts) || maxAttempts < 1)) throw new Error(`Effect "${options.name}": maxAttempts must be a whole number of at least 1`)
  return { kind: 'effect' as const, name: options.name, on: [...options.on], ...(options.when !== undefined && { when: options.when }), ...(maxAttempts !== undefined && { maxAttempts }) }
}

const failure = (error: unknown): EffectResult => ({ ok: false, error: error instanceof Error ? error.message : String(error) })

// A create's or an update's handle: written back when the handler gives one, left as it is when it gives none.
const handle = (value: unknown): EffectResult => (value === undefined ? { ok: true } : { ok: true, value })

const eachRun = <R>(spec: EachSpec<R>): EffectSpec<R>['run'] => {
  const create = async (change: EffectChange<R> & { after: R }, context: EffectContext) => handle(await spec.create?.(change, context))
  const remove = async (change: EffectChange<R> & { before: R }, context: EffectContext): Promise<EffectResult> => {
    await spec.delete?.(change, context)
    return { ok: true, value: null }
  }
  const one = async (change: EffectChange<R>, context: EffectContext): Promise<EffectResult> => {
    const { before, after } = change
    if (!before) return create({ ...change, after: after! }, context)
    if (!after) return remove({ ...change, before }, context)
    if (spec.update) return handle(await spec.update({ ...change, before, after }, context))
    await remove({ ...change, before }, context)
    // The old object is gone, so its handle is cleared when create gives none.
    const created = await create({ ...change, before: null, value: null, after }, context)
    return created.ok && created.value === undefined ? { ok: true, value: null } : created
  }
  // One change at a time, so a handler's failure is its change's alone.
  return async (changes, context) => {
    const results: EffectResult[] = []
    for (const change of changes) results.push(await one(change, context).catch(failure))
    return results
  }
}

/**
 * Keeps outside objects in step with a resource's records: `run` gets the net change of every record that changed since
 * it last ran, in one batch, and answers one result per change. Attach it to the field that holds the outside object's
 * handle with `.effect()`, or to the resource with `.effects()`. See
 * [Effects](docs/website/src/content/docs/reference/effects.mdx).
 *
 * @example
 * ```ts
 * export const appDns: Effect = effect<typeof apps>({
 *   name: 'app_dns',
 *   on: ['data_plane', 'address'],
 *   async run(changes) {
 *     const made = await dns.batch(changes.map((change) => recordsFor(change)))
 *     return changes.map((change) => ({ ok: true, value: made.of(change.key) }))
 *   },
 * })
 * ```
 */
export const effect = Object.assign(<Res extends EffectResource = EffectResource>(spec: EffectSpec<EffectRecord<Res>>): Effect => ({ ...checked(spec), run: spec.run }), {
  /**
   * An effect that takes one change at a time: `create` for a record that came to own an outside object, `update` for
   * a change of a field in `on`, and `delete` for one that no longer owns it. A handler that throws fails its own
   * change alone.
   */
  each: <Res extends EffectResource = EffectResource>(spec: EachSpec<EffectRecord<Res>>): Effect => {
    if (!spec.create && !spec.update && !spec.delete) throw new Error(`Effect "${spec.name}": give it create, update, delete or several`)
    return { ...checked(spec), run: eachRun(spec) }
  },
})
