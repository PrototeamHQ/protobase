import { f, resource, view, type AnyField } from '@protobase/schema'
import { askedOf, type Question } from './question'

const fieldOf = ({ type, choices = [] }: Question) => {
  if (type === 'number') return f.decimal({ precision: 20, scale: 6 })
  if (type === 'yes_no') return f.boolean()
  if (type === 'date') return f.date()
  if (type === 'choice') return f.enum(choices as [string, ...string[]])
  if (type === 'photo') return f.file().capture()
  if (type === 'file') return f.file()
  if (type === 'signature') return f.file().signature()
  return f.text().max(type === 'text' ? 500 : 10_000)
}

/** The questions as the fields of a record of answers, so the app checks and draws them as it does any record. */
export const questionFields = (questions: readonly Question[]): Record<string, AnyField> =>
  Object.fromEntries(askedOf(questions).map((question) => [question.key, question.required ? fieldOf(question) : fieldOf(question).optional()]))

/**
 * The form at `slug` as the page draws it: its questions as a resource of their own, and how each is shown. The resource
 * has a name no resource of the app has, whose translations would else stand in for the words the form's maker chose.
 */
export const questionModels = (slug: string, questions: readonly Question[]) => {
  const name = `form:${slug}`
  const answers = resource(name).table('forms.answers').fields({ id: f.bigint().readOnly(), ...questionFields(questions) }).primaryKey((r) => r.id as never)
  const shown = view<typeof answers>(name).fields((r) => Object.fromEntries(askedOf(questions).map(({ key, label, help, type, choices = [] }) => {
    const labelled = (r as Record<string, any>)[key].label(label)
    const helped = help ? labelled.help(help) : labelled
    if (type === 'long_text') return [key, helped.multiline()]
    return [key, type === 'choice' ? helped.valueLabels(Object.fromEntries(choices.map((choice) => [choice, choice]))) : helped]
  })))
  return { resource: answers.toModel(), view: shown.toModel() }
}
