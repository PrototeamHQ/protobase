import { FieldIssue } from '@protobase/schema'
import { questionFields } from './question-fields'
import { askedOf, type Question } from './question'
import { conditionsOf, holds } from './shown-when'

const isGiven = (value: unknown) => value !== undefined && value !== null && value !== ''

/**
 * The answers given, by question key, each as its question takes it; a `draft` may leave a required one open.
 * A question that does not show for the answers before it needs none, and takes none. Throws a `FieldIssue` with the key of one that does not fit.
 */
export const checkAnswers = (questions: readonly Question[], answers: unknown, { draft = false } = {}) => {
  const refuse = (key: string, message: string) => new FieldIssue('answers', message, [key])
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) throw new FieldIssue('answers', 'Give the answers by question')
  const given = answers as Record<string, unknown>
  const fields = questionFields(questions)
  const unknown = Object.keys(given).find((key) => !Object.hasOwn(fields, key))
  if (unknown !== undefined) throw refuse(unknown, `This form does not ask "${unknown}"`)
  const conditions = conditionsOf(questions)
  const taken: Record<string, unknown> = {}
  for (const { key, label, required } of askedOf(questions)) {
    const value = Object.hasOwn(given, key) ? given[key] : undefined
    const shown = holds(conditions.get(key)!.all, taken)
    if (!isGiven(value)) {
      if (required && shown && !draft) throw refuse(key, `"${label}" needs an answer`)
      continue
    }
    if (!shown) throw refuse(key, `"${label}" is not asked with these answers`)
    const parsed = fields[key]!.schema.safeParse(value)
    if (!parsed.success) throw refuse(key, parsed.error.issues[0]!.message)
    taken[key] = parsed.data
  }
  return taken
}
