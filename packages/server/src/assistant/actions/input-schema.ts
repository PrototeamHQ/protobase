import type { ActionInputModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'

// The inputs an update action asks for (`inputs: (i) => [...]`) as the JSON Schema of the answers a client sends,
// each checked as the action's dialog checks it.

const text = messages('assistant/action')

const decimalPattern = '^-?\\d+(\\.\\d+)?$'

const ownBoxes = (input: ActionInputModel, record: Record<string, unknown>) => {
  const held = input.from === undefined ? undefined : record[input.from]
  return Array.isArray(held) ? held.filter((box): box is string => typeof box === 'string') : []
}

/** The boxes a checklist shows on `record`: its `items`, or the texts its `from` field holds. Every one is ticked before it runs. */
export const checklistBoxes = (input: ActionInputModel, record: Record<string, unknown>) => input.items ?? ownBoxes(input, record)

const typed = (input: ActionInputModel, record: Record<string, unknown>): Record<string, unknown> => {
  switch (input.kind) {
    case 'integer':
      return { type: 'integer' }
    case 'decimal':
      return { type: 'string', pattern: decimalPattern }
    case 'boolean':
      return { type: 'boolean' }
    case 'date':
      return { type: 'string', format: 'date' }
    case 'choice':
      return input.options ? { type: 'string', enum: input.options.map((option) => option.value) } : { type: ['string', 'integer'] }
    case 'checklist': {
      const boxes = checklistBoxes(input, record)
      return { type: 'array', items: { type: 'string', enum: boxes }, minItems: boxes.length, uniqueItems: true }
    }
    case 'custom':
      return {}
    default:
      return { type: 'string', ...(input.max !== undefined && { maxLength: input.max }) }
  }
}

const notes = (input: ActionInputModel, locale: Locale) => {
  const words = text(locale)
  return [
    input.help,
    input.options?.some((option) => option.label !== option.value) ? words('choices', { choices: input.options.map((option) => `${option.value} (${option.label})`).join(', ') }) : undefined,
    input.resource !== undefined ? words('recordKey', { resource: input.resource }) : undefined,
    input.kind === 'checklist' ? words('tickAll') : undefined,
    input.when !== undefined ? words('askedWhile', { when: input.when }) : undefined,
  ].filter((note): note is string => note !== undefined && note !== '')
}

/** Whether a client must answer the input: asked whatever the other answers are, and required or a checklist, but no yes or no, which never must. */
const mustAnswer = (input: ActionInputModel) => input.when === undefined && ((input.required && input.kind !== 'boolean') || input.kind === 'checklist')

/** The JSON Schema of the answers to an action's inputs on `record`. */
export const inputsSchema = (inputs: readonly ActionInputModel[], record: Record<string, unknown>, locale: Locale) => ({
  type: 'object',
  properties: Object.fromEntries(
    inputs.map((input) => {
      const description = notes(input, locale).join(' ')
      return [input.name, { ...typed(input, record), title: input.label, ...(description && { description }), ...(input.default !== undefined && { default: input.default, examples: [input.default] }) }]
    }),
  ),
  required: inputs.filter(mustAnswer).map((input) => input.name),
  additionalProperties: false,
})
