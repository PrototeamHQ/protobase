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

/** Whether a question with this condition of its own shows, for the answers to the questions above it that show. */
export const holds = (shown_when: ShownWhen | undefined, answers: Record<string, unknown>) =>
  shown_when === undefined || shown_when.answers.includes(answers[shown_when.question] as string | boolean)

// What has to show for each question to show, beside its own condition: its section, and the question it is asked after
const aboveOf = (questions: readonly Question[]) => {
  const byKey = new Map(questions.map((question) => [question.key, question]))
  let section: Question | undefined
  return new Map(questions.map((question) => {
    if (question.type === 'section') section = question
    const above = [question === section ? undefined : section, question.shown_when && byKey.get(question.shown_when.question)]
    return [question, above.filter((each) => each !== undefined)]
  }))
}

/** The first question or heading no answers can show, as it and what has to show with it want different answers to one question. */
export const neverShown = (questions: readonly Question[]) => {
  const above = aboveOf(questions)
  return questions.find((question) => {
    const wanted = new Map<string, ShownWhen['answers']>()
    // It grows while it is walked, with each question once
    const needed = new Set([question])
    for (const each of needed) {
      for (const other of above.get(each)!) needed.add(other)
      if (!each.shown_when) continue
      const { question: asked, answers } = each.shown_when
      const left = (wanted.get(asked) ?? answers).filter((answer) => answers.includes(answer))
      if (left.length === 0) return true
      wanted.set(asked, left)
    }
    return false
  })
}

/** The condition as the form's page reads it, where an answer counts only while its question shows. */
export const conditionText = ({ question, answers }: ShownWhen) => {
  const is = where.eq as (path: string, value: string | boolean) => ReturnType<typeof where.or>
  return printFilter(where.or(...answers.map((answer) => is(`@form.${question}`, answer))))
}
