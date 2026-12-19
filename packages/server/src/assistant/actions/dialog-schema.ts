import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import type { DialogInput } from './dialog-walk'

// A dialog's inputs as the JSON Schema of the answers a client sends: each by its name, titled by its label, with the
// checks the browser makes as a pattern and its choices as an enum.

const text = messages('assistant/action')

/** One email address, as the browser's form takes it. */
export const emailPattern = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'

/** A date as the browser's form takes it, `YYYY-MM-DD`. */
export const datePattern = '^\\d{4}-\\d{2}-\\d{2}$'

/** A number as the browser's form takes it, written as text: what `Number()` reads as a finite number, without spaces. */
export const numberPattern = '^-?(\\d+\\.?\\d*|\\.\\d+)([eE][-+]?\\d+)?$'

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

/** Whether the input's default answers it on every run: written in the dialog, and not empty. */
export const settledAnswer = (input: DialogInput) => input.settled && !isEmpty(input.default)

// A default from the record or a read the walk filled: one still waiting for an answer is no value to offer
const readDefault = (input: DialogInput) => !input.settled && !input.waits && !isEmpty(input.default)

/**
 * Whether a client must answer the input: one the dialog requires, without a default that answers it, and one whose
 * default comes from the record or a read, which may change before the run, so the person approves the value it posts.
 * One that may not be asked, inside a condition the server cannot tell about yet, need not be.
 */
export const mustAnswer = (input: DialogInput) => input.when.length === 0 && ((input.required && !settledAnswer(input)) || input.waits === true || readDefault(input))

// What a Select shows without holding it, while no default, an empty one included, replaces it: the choice's own id to
// pass to keep it, unless it is none of the choices, which no answer can be
const shownNote = (input: DialogInput, locale: Locale) => {
  if (isEmpty(input.shows) || (input.default !== undefined && input.default !== null)) return
  if (input.choices === undefined) return text(locale)('shows', { value: JSON.stringify(input.shows) })
  const choice = input.choices.find((candidate) => String(candidate.id) === String(input.shows))
  return choice ? text(locale)('shows', { value: JSON.stringify(choice.id) }) : text(locale)('showsNoChoice', { value: JSON.stringify(input.shows) })
}

const notes = (input: DialogInput, locale: Locale) => {
  const words = text(locale)
  const named = input.choices?.filter((choice) => String(choice.id) !== choice.name) ?? []
  return [
    input.help,
    named.length > 0 ? words('choices', { choices: named.map((choice) => `${String(choice.id)} (${choice.name})`).join(', ') }) : undefined,
    input.block !== 'Input' && input.choices === undefined ? words('choicesLater') : undefined,
    readDefault(input) ? words('readDefault', { value: JSON.stringify(input.default) }) : undefined,
    input.waits ? words('readDefaultLater') : undefined,
    shownNote(input, locale),
    input.when.length > 0 ? words('askedWhile', { when: input.when.join(' AND ') }) : undefined,
  ].filter((note): note is string => note !== undefined && note !== '')
}

const typed = (input: DialogInput) => {
  if (input.choices) {
    const ids = input.choices.map((choice) => choice.id)
    return { ...(ids.every((id) => typeof id === 'string') ? { type: 'string' } : ids.every((id) => typeof id === 'number') ? { type: 'number' } : {}), enum: ids }
  }
  // A choice whose list a read gives later may be of texts or numbers
  if (input.block !== 'Input') return { type: ['string', 'number'] }
  if (input.type === 'email') return { type: 'string', format: 'email', pattern: emailPattern }
  // A number as the browser's form posts it, as text, or as a JSON number, as a default may be written
  if (input.type === 'number') return { type: ['string', 'number'], pattern: numberPattern }
  if (input.type === 'date') return { type: 'string', format: 'date', pattern: datePattern }
  return { type: 'string' }
}

/** The JSON Schema of the answers to one dialog's inputs, those that may be asked. */
export const dialogSchema = (inputs: readonly DialogInput[], locale: Locale) => {
  const asked = inputs.filter((input) => !input.hidden)
  return {
    type: 'object',
    properties: Object.fromEntries(
      asked.map((input) => {
        const description = notes(input, locale).join(' ')
        const value = input.waits ? undefined : input.default
        return [input.name, { ...typed(input), title: input.label, ...(description && { description }), ...(!isEmpty(value) && { default: value, examples: [value] }) }]
      }),
    ),
    required: asked.filter(mustAnswer).map((input) => input.name),
    additionalProperties: false,
  }
}

/**
 * The JSON Schema of a flow's answers: one dialog's inputs by name, or, for a flow that opens several, each dialog's
 * answers under its name, as each dialog keeps a form of its own.
 */
export const flowSchema = (dialogs: ReadonlyArray<{ name: string; title?: string; inputs: readonly DialogInput[] }>, locale: Locale) => {
  if (dialogs.length === 1) return dialogSchema(dialogs[0]!.inputs, locale)
  const schemas = dialogs.map((dialog) => ({ dialog, schema: dialogSchema(dialog.inputs, locale) }))
  return {
    type: 'object',
    properties: Object.fromEntries(schemas.map(({ dialog, schema }) => [dialog.name, { ...schema, ...(dialog.title && { title: dialog.title }) }])),
    required: schemas.filter(({ schema }) => schema.required.length > 0).map(({ dialog }) => dialog.name),
    additionalProperties: false,
  }
}
