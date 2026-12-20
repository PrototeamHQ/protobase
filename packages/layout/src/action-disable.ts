import type { ResourceModel } from '@protobase/schema'
import { fillText, textPlaceholders, valueText } from '@protobase/schema/internal'
import { conditionProblems } from './check-condition'
import { evaluateCondition, parseCondition } from './condition'
import { resolveFieldPath } from './field-path'
import { recordValue } from './text/record-value'

/**
 * One condition under which an `Action` block shows its action disabled, whatever its view allows: `when`, an AIP-160
 * condition over the record it runs on, such as `NOT isNull(unclear)`; `reason`, why, its `{{field}}` slots filled from
 * that record; `offer`, another action of the same view its dialog offers instead, such as one that asks again; and
 * `looksEnabled`, for a condition that only explains, such as a sign-off not yet ticked through: the button looks as it
 * does when it may be pressed, and its dialog shows Cancel and the action's own button, disabled, in place of Close.
 */
export type ActionDisable = { when: string; reason: string; offer?: string; looksEnabled?: boolean }

/** Whether `value` is a list of disable conditions, as a tree written without TypeScript may not hold. */
export const isActionDisableList = (value: unknown): value is ActionDisable[] =>
  Array.isArray(value) &&
  value.every((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    const entry = item as Record<string, unknown>
    return (
      typeof entry.when === 'string' &&
      typeof entry.reason === 'string' &&
      (entry.offer === undefined || typeof entry.offer === 'string') &&
      (entry.looksEnabled === undefined || typeof entry.looksEnabled === 'boolean') &&
      Object.keys(entry).every((name) => ['when', 'reason', 'offer', 'looksEnabled'].includes(name))
    )
  })

/** A disable condition that holds on a record: its reason, filled from the record, the action it offers, and whether the button looks enabled. */
export type HeldDisable = { reason: string; offer?: string; looksEnabled?: boolean }

/**
 * The block's disable conditions that hold on `record`, in order, each reason filled from it. A condition that does
 * not parse throws: the server refuses it at startup, so one only reaches here from a tree it never checked.
 */
export const heldDisables = (disable: readonly ActionDisable[] | undefined, record: Record<string, unknown> | undefined): HeldDisable[] => {
  if (!disable || !record) return []
  return disable.flatMap((entry) => {
    const condition = parseCondition(entry.when)
    if (!condition.ok) throw new Error(`<Action disable when="${entry.when}">: ${condition.message}`)
    if (!evaluateCondition(condition, Object.fromEntries(condition.paths.map((path) => [path, recordValue(record, path)])))) return []
    return [{ reason: fillText(entry.reason, (path) => valueText(recordValue(record, path))), ...(entry.offer !== undefined && { offer: entry.offer }), ...(entry.looksEnabled === true && { looksEnabled: true }) }]
  })
}

/** Each reason once, in order, of the disable conditions held on several records. */
export const distinctReasons = (held: readonly HeldDisable[]) => [...new Set(held.map((entry) => entry.reason))]

type DisableCheck = { models: Record<string, ResourceModel>; resource: string; actions: ReadonlySet<string> }

/**
 * What is wrong with a block's disable conditions on `resource`, the records its action runs on: a condition that names
 * what the record does not have, an empty reason, a slot of the reason that is no field of it, or an offer of an action
 * its view does not have.
 */
export const disableProblems = (disable: readonly ActionDisable[], { models, resource, actions }: DisableCheck): string[] =>
  disable.flatMap((entry, index) => {
    const place = `disable[${index}]`
    const reason = entry.reason.trim() === '' ? [`${place}: "reason" is empty`] : []
    const slots = textPlaceholders(entry.reason).flatMap((path) => {
      const resolved = resolveFieldPath(models, resource, path)
      return resolved.ok ? [] : [`${place}: reason: ${resolved.message}`]
    })
    const offer = entry.offer === undefined || actions.has(entry.offer) ? [] : [`${place}: offers no action "${entry.offer}" on ${resource}; declare it with view('${resource}').actions(...)`]
    return [...conditionProblems(entry.when, resource, models).map((problem) => `${place}: ${problem}`), ...reason, ...slots, ...offer]
  })
