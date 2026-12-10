/**
 * An effect a resource declares (`.effects()`), or a field holds the handle of (`.effect()` on the field): what the
 * server needs to capture its changes, beside the code that runs, which the resource keeps.
 */
export type EffectModel = {
  /** Its name across the app. */
  name: string
  /** The field its run writes the outside object's handle back into; none for an effect on the resource. */
  field?: string
  /** The fields whose change runs it on an update. */
  on: string[]
  /** The filter the record owns the outside object while it holds. */
  when?: string
  /** Tries of one change before it becomes a dead letter. */
  maxAttempts?: number
}
