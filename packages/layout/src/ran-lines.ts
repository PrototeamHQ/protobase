import { fillText, valueText } from '@protobase/schema/internal'
import { evaluateCondition, parseCondition } from './condition'

/** One line an `Action` block may say once its run succeeded: `text` while `when` holds, or always without it. */
export type RanLine = { when?: string; text: string }

/** An `Action`'s `ran`: one line, or lines of which it says the first whose `when` holds. */
export type Ran = string | RanLine[]

export const isRan = (value: unknown): value is Ran =>
  typeof value === 'string' ||
  (Array.isArray(value) &&
    value.length > 0 &&
    value.every((item: unknown) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
      const entry = item as Record<string, unknown>
      return typeof entry.text === 'string' && (entry.when === undefined || (typeof entry.when === 'string' && parseCondition(entry.when).ok)) && Object.keys(entry).every((name) => name === 'when' || name === 'text')
    }))

/**
 * The line a run that succeeded says: `ran` itself, or its first line whose `when` holds, its `{{…}}` filled; none
 * when no line holds. `value` reads a path, such as `@data.merge.merged` of what the flow's call named `merge` answered.
 */
export const ranLine = (ran: Ran, value: (path: string) => unknown): string | undefined => {
  const fill = (text: string) => fillText(text, (path) => valueText(value(path)))
  if (typeof ran === 'string') return fill(ran)
  const line = ran.find((entry) => {
    if (entry.when === undefined) return true
    const condition = parseCondition(entry.when)
    if (!condition.ok) throw new Error(`<Action ran when="${entry.when}">: ${condition.message}`)
    return evaluateCondition(condition, Object.fromEntries(condition.paths.map((path) => [path, value(path)])))
  })
  return line && fill(line.text)
}
