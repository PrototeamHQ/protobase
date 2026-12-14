import { describe, expect, it } from 'vitest'
import { codeText } from './code-format'

describe('codeText', () => {
  it("writes a region code as the country's name in the locale", () => {
    expect(codeText('IE', 'country', 'en')).toBe('Ireland')
    expect(codeText('NL', 'country', 'nl')).toBe('Nederland')
  })

  it("writes a currency code as its sign, or the code where the locale has none", () => {
    expect(codeText('GBP', 'currencySign', 'en-IE')).toBe('£')
    expect(codeText('EUR', 'currencySign', 'en-IE')).toBe('€')
    expect(codeText('CHF', 'currencySign', 'en-IE')).toBe('CHF')
  })

  it('writes a code Intl does not take as it is', () => {
    expect(codeText('E', 'currencySign', 'en')).toBe('E')
    expect(codeText('1', 'country', 'en')).toBe('1')
  })
})
