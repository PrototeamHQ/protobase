import type { Kysely } from 'kysely'

/**
 * One record's net change, as an effect acts on it: every change since the effect last acted on the record, as one.
 * `before` is the record as the effect last acted on it, `after` the record now; either is `null` while the record owns
 * no outside object: before it was created, once it is deleted or soft deleted, and while `when` does not hold.
 */
export type EffectChange<R> = {
  /** The record's key as its URL has it. */
  key: string
  /** The record as the effect last acted on it, by field name, without sensitive fields; `null` while it owned nothing. */
  before: R | null
  /** The record now, by field name, without sensitive fields; `null` once it owns nothing. */
  after: R | null
  /**
   * The handle the effect wrote back last, from `before`, for an effect on a field: what its outside object is known by.
   * `null` without one, and for an effect on the resource.
   */
  value: unknown
}

/**
 * What became of one change: `ok: true` once the outside object is in step, with the `value` to write back into the
 * effect's field, or none to leave it as it is; `ok: false` retries that change alone, with backoff.
 */
export type EffectResult =
  | {
      /** In step. */
      ok: true
      /** The handle written into the effect's field; without it the field stays as it is. */
      value?: unknown
    }
  | {
      /** Not in step: tried again alone, after a wait. */
      ok: false
      /** Why, kept with the change and on its dead letter. */
      error: string
    }

/** What `run` gets beside the changes. */
export type EffectContext = {
  /** The app's database, with no access rules or organization scope. */
  db: Kysely<any>
  /** Aborted when the run times out or the worker shuts down. */
  signal: AbortSignal
}

/**
 * An effect as a field's `.effect()` or a resource's `.effects()` takes it. Give it this type where the resource holds
 * the effect that is typed by it, as TypeScript cannot infer a type that refers to itself.
 */
export type Effect = {
  /** Marks it as an effect. */
  readonly kind: 'effect'
  /** Its name across the app. */
  readonly name: string
  /** The fields whose change runs it on an update. */
  readonly on: readonly string[]
  /** The filter the record owns the outside object while it holds. */
  readonly when?: string
  /** Tries of one change before it becomes a dead letter. */
  readonly maxAttempts?: number
  /** Brings the outside objects in step with a batch of changes, one result per change. */
  readonly run: (changes: EffectChange<any>[], context: EffectContext) => Promise<EffectResult[]>
}
