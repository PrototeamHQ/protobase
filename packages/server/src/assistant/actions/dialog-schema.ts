import type { DialogInput } from './dialog-walk'

// A dialog's inputs as the JSON Schema of the answers a client sends: each by its name, titled by its label, with the
// checks the browser makes as a pattern and its choices as an enum.

/** One email address, as the browser's form takes it. */
export const emailPattern = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'

/** A number as the browser's form takes it, written as text: what `Number()` reads as a finite number, without spaces. */
export const numberPattern = '^-?(\\d+\\.?\\d*|\\.\\d+)([eE][-+]?\\d+)?$'

const choiceNote = (input: DialogInput) => {
  const named = input.choices?.filter((choice) => String(choice.id) !== choice.name) ?? []
  return named.length > 0 ? `Choices: ${named.map((choice) => `${String(choice.id)} (${choice.name})`).join(', ')}.` : undefined
}

const notes = (input: DialogInput) =>
  [
    input.help,
    choiceNote(input),
    input.block !== 'Input' && input.choices === undefined ? 'Its choices come from a read of the answers before it; get_action names them once those are known.' : undefined,
    input.shows !== undefined && input.shows !== null && input.shows !== '' ? `Shows ${JSON.stringify(input.shows)} until another is chosen; leave it out to keep that.` : undefined,
    input.when.length > 0 ? `Asked only while ${input.when.join(' AND ')} holds.` : undefined,
  ].filter((note): note is string => note !== undefined && note !== '')

const typed = (input: DialogInput) => {
  if (input.choices) {
    const ids = input.choices.map((choice) => choice.id)
    return { ...(ids.every((id) => typeof id === 'string') ? { type: 'string' } : ids.every((id) => typeof id === 'number') ? { type: 'number' } : {}), enum: ids }
  }
  if (input.type === 'email') return { type: 'string', format: 'email', pattern: emailPattern }
  if (input.type === 'number') return { type: 'string', pattern: numberPattern }
  return { type: 'string' }
}

/** Whether a client must answer the input: required, with no default to hold, and asked whatever the other answers are. */
export const mustAnswer = (input: DialogInput) => input.required && input.default === undefined && input.when.length === 0

/** The JSON Schema of the answers to a flow's inputs, the inputs of all its dialogs together. */
export const dialogSchema = (inputs: readonly DialogInput[]) => ({
  type: 'object',
  properties: Object.fromEntries(
    inputs.map((input) => {
      const description = notes(input).join(' ')
      const value = input.default
      return [input.name, { ...typed(input), title: input.label, ...(description && { description }), ...(value !== undefined && value !== '' && { default: value, examples: [value] }) }]
    }),
  ),
  required: inputs.filter(mustAnswer).map((input) => input.name),
  additionalProperties: false,
})
