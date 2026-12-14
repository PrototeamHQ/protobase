import { describe, expect, it } from 'vitest'
import { standardPrintable, unprintable } from './printable'

const code = (character: string) => character.codePointAt(0)!

describe('standardPrintable', () => {
  it("takes Windows-1252's letters and signs, and nothing outside them", () => {
    for (const character of ['A', '~', ' ', 'é', 'ÿ', '€', '’', '—', 'Ž']) expect(standardPrintable(code(character))).toBe(true)
    for (const character of ['ł', 'Ł', '→', '✓', '\t', '\u0081', '😀']) expect(standardPrintable(code(character))).toBe(false)
  })
})

describe('unprintable', () => {
  it('names the first character a text is printed in a font that lacks', () => {
    expect(unprintable([{ text: 'Total €12', family: undefined }], new Map())).toBeUndefined()
    expect(unprintable([{ text: 'Łódź', family: 'Helvetica' }], new Map())).toEqual({ character: 'Ł', text: 'Łódź' })
  })

  it("checks a document's own font by what it has", () => {
    const noto = new Map([['Noto 1a2b', (point: number) => point !== code('→')]])
    expect(unprintable([{ text: 'Łódź', family: 'Noto 1a2b' }], noto)).toBeUndefined()
    expect(unprintable([{ text: 'A → B', family: 'Noto 1a2b' }], noto)).toEqual({ character: '→', text: 'A → B' })
  })

  it('takes a line break in any font, which has no glyph for it', () => {
    const letters = new Map([['Noto 1a2b', (point: number) => point !== code('\n')]])
    expect(unprintable([{ text: 'A\nB', family: 'Noto 1a2b' }, { text: 'A\nB', family: undefined }], letters)).toBeUndefined()
  })
})
