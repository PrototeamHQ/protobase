export const optionValues = (values: readonly unknown[]) => `Choose ${values.map((value) => JSON.stringify(value)).join(' or ')}.`

export const existingDefaultError = (key: string, option: string) =>
  `Module ${key} added kept option "${option}" without an existingDefault. Declare the value that preserves behavior for existing installations.`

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

export const unknownOption = (owner: string, suggestion?: string) => {
  const help = suggestion ? `Did you mean "${suggestion}"?` : `Remove it or use an option declared by ${owner}.`
  return `Unknown option. ${help}`
}
