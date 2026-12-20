import { evaluateCondition, parseCondition } from '@protobase/layout'
import type { FieldChangeRule } from '@protobase/schema'
import { recordValueAt } from '@protobase/schema/internal'

/**
 * The rule a change of field `name` to `value` follows: the first whose `when` holds on the record with that value, or
 * one without `when`; none when no rule holds, so the change is a plain one.
 */
export const pickRule = (rules: readonly FieldChangeRule[] | undefined, record: Readonly<Record<string, unknown>>, name: string, value: unknown): FieldChangeRule | undefined => {
  const changed = { ...record, [name]: value }
  return rules?.find((rule) => {
    if (rule.when === undefined) return true
    const parsed = parseCondition(rule.when)
    return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, recordValueAt(changed, path)])))
  })
}

/** Whether a rule asks first, in a dialog: it has a question or fields to ask for. */
export const asksFirst = (rule: FieldChangeRule) => rule.confirm !== undefined || (rule.fields?.length ?? 0) > 0
