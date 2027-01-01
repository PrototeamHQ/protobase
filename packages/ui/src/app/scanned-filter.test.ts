import { expect, it } from 'vitest'
import { scannedFilter } from './scanned-filter'

it('asks for exactly the code, a * in it too', () => {
  expect(scannedFilter('sku', '4006381333931')).toBe('in(sku, "4006381333931")')
  expect(scannedFilter('sku', '*')).toBe('in(sku, "*")')
})

it('stays within the records the picker offers', () => {
  expect(scannedFilter('sku', 'A-1', 'active = true')).toBe('(active = true) AND (in(sku, "A-1"))')
})
