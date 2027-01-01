import { expect, it } from 'vitest'
import { printedCode } from './printed-code'

it('gives a UPC-A code its twelve printed digits, whichever way a reader gives it', () => {
  expect(printedCode({ format: 'ean_13', rawValue: '0036000291452' })).toBe('036000291452')
  expect(printedCode({ format: 'upc_a', rawValue: '0036000291452' })).toBe('036000291452')
  expect(printedCode({ format: 'upc_a', rawValue: '036000291452' })).toBe('036000291452')
})

it('leaves every other code as it is, a leading 0 too', () => {
  expect(printedCode({ format: 'ean_13', rawValue: '5901234123457' })).toBe('5901234123457')
  expect(printedCode({ format: 'code_128', rawValue: '0036000291452' })).toBe('0036000291452')
})
