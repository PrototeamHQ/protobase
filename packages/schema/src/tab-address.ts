import { recordWords } from './app-address'

// A record page's tab opens at `?tab=<title>`, or at a parameter of the record's address the view names for it, such
// as `?branch=development`: a name of its own, which none of the record's own address words takes.

const paramName = /^[a-z][a-z0-9_]*$/

/** Why a tab's address cannot be one: a parameter that is no name or one the record's address takes, or a value without one. */
export const tabAddressProblem = ({ param, value, gone }: { param?: string; value?: string; gone?: string }): string | undefined => {
  if (param === undefined && gone !== undefined) return '"gone" goes with "param", whose value it answers when no tab has it'
  if (param === undefined) return value === undefined ? undefined : '"value" goes with "param", the query parameter it is the value of'
  if (gone !== undefined && gone.trim() === '') return '"gone" is empty'
  if (!paramName.test(param)) return `"param" "${param}" is no parameter name, which is lowercase words joined by _, such as branch`
  if (recordWords.has(param)) return `"param" "${param}" is a word of the record's own address; name another, such as branch`
  return value !== undefined && value.trim() === '' ? '"value" is empty' : undefined
}
