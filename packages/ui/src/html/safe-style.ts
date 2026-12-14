import { styleProperties } from './html-allowlist'

const kept: ReadonlySet<string> = new Set(styleProperties)

// Words, numbers, units, #colours, commas and quoted names; a bracket only as a colour function's
const plainValue = /^[\w\s#.,%'"-]*$/
const colourFunction = /\b(?:rgba?|hsla?)\(([\d\s.,%/-]*)\)/gi
// A quoted name may hold the other quote, as `"Bob's Font"` does
const quotedName = /"[^"]*"|'[^']*'/g
const closedQuotes = (value: string) => !/['"]/.test(value.replace(quotedName, ''))

const safeValue = (value: string) => {
  const withoutColours = value.replace(colourFunction, 'colour')
  return value.trim() !== '' && plainValue.test(withoutColours) && closedQuotes(value)
}

/**
 * The declarations of a `style` attribute HTML keeps: the allowed properties with plain values, each of the others
 * dropped; empty when none is left.
 */
export const safeStyle = (style: string) =>
  style
    .split(';')
    .flatMap((declaration) => {
      const colon = declaration.indexOf(':')
      if (colon === -1) return []
      const property = declaration.slice(0, colon).trim().toLowerCase()
      const value = declaration.slice(colon + 1).trim()
      return kept.has(property) && safeValue(value) ? [`${property}: ${value}`] : []
    })
    .join('; ')
