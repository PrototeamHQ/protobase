import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { frameThemeTokens } from './frame-theme'

const contract = () => {
  const css = readFileSync(path.join(import.meta.dirname, '../../tokens.css'), 'utf8')
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))
  return [...root.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name!)
}

describe('the theme a frame draws in', () => {
  it("names every token of the app's contract, which the app's components read in a frame too", () => {
    expect(contract().filter((name) => !(frameThemeTokens as readonly string[]).includes(name))).toEqual([])
  })
})
