import { FieldIssue, printFilter, where } from '@protobase/schema'
import { choicesIn } from './choices'
import type { Question, ShownWhen } from './question'

/** What a question shows for, as its author wrote it: answers to a question, one per line. */
export type ShownFor = Pick<Question, 'key' | 'label' | 'type' | 'choices'>

const yesNo = new Map([['yes', true], ['no', false]])

/** The answers to `asked` its author wrote, one per line, as they are stored. Throws what `refuse` makes of one nobody can give. */
export const answersTo = (asked: Pick<Question, 'label' | 'type' | 'choices'>, text: string, refuse: (problem: string) => Error) => {
  if (asked.type !== 'choice' && asked.type !== 'yes_no') throw refuse(`and "${asked.label}" is no choice and no yes or no`)
  return choicesIn(text).map((answer) => {
    const given = asked.type === 'yes_no' ? yesNo.get(answer.toLowerCase()) : asked.choices?.find((choice) => choice === answer)
    if (given === undefined) throw refuse(`and "${answer}" is no answer to "${asked.label}"`)
    return given
  })
}

/** The condition of the question `label` on an answer to `asked`, one of the questions `above` it. Throws what is wrong with it. */
export const shownWhen = (label: string, asked: ShownFor | undefined, text: string, above: readonly ShownFor[]): ShownWhen => {
  const refuse = (problem: string) => new FieldIssue('template_id', `"${label}" shows only for some answers, ${problem}`)
  if (!asked || !above.includes(asked)) throw refuse(`and the question they are given to has to stand above it`)
  return { question: asked.key, answers: answersTo(asked, text, refuse) }
}

/**
 * All that has to hold for each question to show, by its key: its own condition, that of the section it is in, and what
 * the questions they ask after show for themselves, as an answer that no longer shows counts for nothing.
 */
export const conditionsOf = (questions: readonly Question[]) => {
  const conditions = new Map<string, { own: ShownWhen[]; all: ShownWhen[] }>()
  let section: ShownWhen[] = []
  for (const { key, type, shown_when } of questions) {
    const own = shown_when ? [...(conditions.get(shown_when.question)?.all ?? []), shown_when] : []
    if (type === 'section') section = own
    conditions.set(key, { own, all: type === 'section' ? own : [...new Set([...section, ...own])] })
  }
  return conditions
}

/** The first question or heading no answers can show, as its conditions, with those of its section, want different answers to one question. */
export const neverShown = (questions: readonly Question[]) => {
  const conditions = conditionsOf(questions)
  return questions.find(({ key }) => {
    const { all } = conditions.get(key)!
    return all.some(({ question, answers }) => !answers.some((answer) => all.every((other) => other.question !== question || other.answers.includes(answer))))
  })
}

/** Whether every condition holds for the answers given so far. */
export const holds = (conditions: readonly ShownWhen[], answers: Record<string, unknown>) =>
  conditions.every(({ question, answers: wanted }) => wanted.includes(answers[question] as string | boolean))

/** The conditions as the form's page reads them; `undefined` where there are none. */
export const conditionText = (conditions: readonly ShownWhen[]) => {
  if (conditions.length === 0) return
  const is = where.eq as (path: string, value: string | boolean) => ReturnType<typeof where.and>
  return printFilter(where.and(...conditions.map(({ question, answers }) => where.or(...answers.map((answer) => is(`@form.${question}`, answer))))))
}
