import { closest, distance } from 'fastest-levenshtein'

export const optionValues = (values: readonly unknown[]) => `Choose ${values.map((value) => JSON.stringify(value)).join(' or ')}.`

export const optionType = (type: string) => {
  switch (type) {
    case 'string': return 'text'
    case 'boolean': return 'true or false'
    case 'null': return 'null'
    case 'array': return 'a list'
    case 'object': return 'an object'
    case 'integer': return 'a whole number'
    default: return `a ${type}`
  }
}

export const expectedOption = (choices: readonly string[]) => `Expected ${[...new Set(choices)].join(' or ')}.`

export const unknownOption = (key: string, known: readonly string[], owner: string) => {
  const near = known.length ? closest(key, known) : undefined
  const help = near && distance(key, near) <= 2 ? `Did you mean "${near}"?` : `Remove it or use an option declared by ${owner}.`
  return `Unknown option. ${help}`
}
