import { describe, expect, it } from 'vitest'
import { standardPrintable, unprintable } from './printable'

const code = (character: string) => character.codePointAt(0)!

describe('standardPrintable', () => {
  it("takes Windows-1252's letters and signs, and nothing outside them", () => {
    for (const character of ['A', '~', ' ', 'é', 'ÿ', '€', '’', '—', 'Ž']) expect(standardPrintable(code(character))).toBe(true)
    for (const character of ['ł', 'Ł', '→', '✓', '\t', '\u0081', '😀']) expect(standardPrintable(code(character))).toBe(false)
  })
})

describe('standardPrintable of a localized number', () => {
  it('takes the narrow space and the hyphens React PDF writes as others', () => {
    const number = new Intl.NumberFormat('fr-FR').format(1234.5)
    expect(number).toContain('\u202f')
    for (const character of [...number, '\u2010', '\u2011']) expect(standardPrintable(code(character))).toBe(true)
  })
})

describe('unprintable', () => {
  it('names the first character a text is printed in a font that lacks', () => {
    expect(unprintable([{ text: 'Total €12', style: {} }], () => standardPrintable)).toBeUndefined()
    expect(unprintable([{ text: 'Łódź', style: { fontFamily: 'Helvetica' } }], () => standardPrintable)).toEqual({ character: 'Ł', text: 'Łódź' })
  })

  it("checks a document's own font by what it has", () => {
    const noto = () => (point: number) => point !== code('→')
    expect(unprintable([{ text: 'Łódź', style: { fontFamily: 'Noto 1a2b' } }], noto)).toBeUndefined()
    expect(unprintable([{ text: 'A → B', style: { fontFamily: 'Noto 1a2b' } }], noto)).toEqual({ character: '→', text: 'A → B' })
  })

  it('takes a line break in any font, which has no glyph for it', () => {
    const letters = () => (point: number) => point !== code('\n')
    expect(unprintable([{ text: 'A\nB', style: { fontFamily: 'Noto 1a2b' } }, { text: 'A\nB', style: {} }], letters)).toBeUndefined()
  })
})
