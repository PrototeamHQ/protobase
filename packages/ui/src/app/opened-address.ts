import type { AppAddress } from '@protobase/schema'
import { evaluateCondition, parseCondition } from '@protobase/layout'
import { addressPlaceholders, fillAddress } from '@protobase/schema/internal'

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

// The view's condition reads the record's own fields, which the server checked as it started
const holdsOn = (when: string, record: Record<string, unknown>) => {
  const parsed = parseCondition(when)
  return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, record[path]])))
}

/**
 * The address a record's page opens in its place, when `when` holds of the record or there is none: the first of `choices` whose `{{field}}`s all have a value in the
 * record, filled from it, as a row button picks its choice. None when no choice fits, such as a workflow run of no
 * workflow, so the record's own page shows instead.
 */
export const openedAddress = (choices: readonly AppAddress[], record: Record<string, unknown>, when?: string): AppAddress | undefined => {
  if (when !== undefined && !holdsOn(when, record)) return
  const choice = choices.find((to) => !addressPlaceholders(to).some((name) => isEmpty(record[name])))
  return choice && fillAddress(choice, record)
}
