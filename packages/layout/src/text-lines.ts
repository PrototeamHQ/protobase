import { fillText, valueText } from '@protobase/schema/internal'
import { evaluateCondition, parseCondition } from './condition'

/** One line of a text that changes with state: `text` while `when` holds, or always without it. */
export type TextLine = { when?: string; text: string }

/**
 * A text a block shows that may change with what it reads: one text, or lines of which it shows the first whose `when`
 * holds, such as a button's `[{ when: '@form.sending', text: 'Adding…' }, { text: 'Add' }]`.
 */
export type TextLines = string | TextLine[]

export const isTextLines = (value: unknown): value is TextLines =>
  typeof value === 'string' ||
  (Array.isArray(value) &&
    value.length > 0 &&
    value.every((item: unknown) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
      const entry = item as Record<string, unknown>
      return typeof entry.text === 'string' && (entry.when === undefined || (typeof entry.when === 'string' && parseCondition(entry.when).ok)) && Object.keys(entry).every((name) => name === 'when' || name === 'text')
    }))

/**
 * The text `lines` shows: itself, or its first line whose `when` holds, its `{{…}}` filled; none when no line holds.
 * `value` reads a path, such as `@form.sending` or `@data.merge.merged` of what the flow's call named `merge` answered.
 */
export const lineOf = (lines: TextLines, value: (path: string) => unknown): string | undefined => {
  const fill = (text: string) => fillText(text, (path) => valueText(value(path)))
  if (typeof lines === 'string') return fill(lines)
  const line = lines.find((entry) => {
    if (entry.when === undefined) return true
    const condition = parseCondition(entry.when)
    if (!condition.ok) throw new Error(`a line's when "${entry.when}": ${condition.message}`)
    return evaluateCondition(condition, Object.fromEntries(condition.paths.map((path) => [path, value(path)])))
  })
  return line && fill(line.text)
}
