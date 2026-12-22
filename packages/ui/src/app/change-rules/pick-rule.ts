import { evaluateCondition, isReaderPath, parseCondition } from '@protobase/layout'
import type { FieldChangeRule } from '@protobase/schema'
import { recordValueAt } from '@protobase/schema/internal'

/**
 * The rule a change of field `name` to `value` follows: the first whose `when` holds on the record with that value, its
 * `@root.<field>` on `root`, the record page's own record, its `@user.<name>` and `@session.<name>` on `reader`, what
 * the session says of the person, or one without `when`; none when no rule holds, so the change is a plain one. Away
 * from a record page, `@root` reads empty.
 */
export const pickRule = (rules: readonly FieldChangeRule[] | undefined, record: Readonly<Record<string, unknown>>, name: string, value: unknown, root?: Readonly<Record<string, unknown>>, reader: Readonly<Record<string, unknown>> = {}): FieldChangeRule | undefined => {
  const changed = { ...record, [name]: value }
  const valueAt = (path: string) => {
    if (isReaderPath(path)) return reader[path]
    return path.startsWith('@root.') ? (root ? recordValueAt(root, path.slice('@root.'.length)) : undefined) : recordValueAt(changed, path)
  }
  return rules?.find((rule) => {
    if (rule.when === undefined) return true
    const parsed = parseCondition(rule.when)
    return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, valueAt(path)])))
  })
}

/** Whether a rule asks first, in a dialog: it has a question or fields to ask for. */
export const asksFirst = (rule: FieldChangeRule) => rule.confirm !== undefined || (rule.fields?.length ?? 0) > 0
