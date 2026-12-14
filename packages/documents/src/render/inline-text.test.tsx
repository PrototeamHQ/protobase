/** @jsxImportSource @protobase/layout */
import { DateField, DateRangeField, NumberField, scopeValue, TextField, type LayoutNode, type ValueScope } from '@protobase/layout'
import type { DocumentData } from '@protobase/server'
import { describe, expect, it } from 'vitest'
import { inlineText } from './inline-text'

const record = { number: 'INV-7', country: 'BE', currency: 'EUR', total: 1234.5, issued_on: '2026-10-19', starts: '2026-10-01', ends: '2026-10-31', notes: '' }
const scope: ValueScope = { stack: [], root: record }
const data = { scope, rows: () => [], value: async (path, at) => (path === 'client_id.name' ? 'Ada' : path === 'plan_id.ends' ? '2026-12-31' : scopeValue(at, path)), holds: async () => false, locale: 'en-GB' } as DocumentData

const text = (node: LayoutNode) => inlineText(node, scope, data)

describe('inlineText', () => {
  it('writes a text, a country code by its name and a currency code by its sign', async () => {
    expect(await text(<TextField source="number" />)).toBe('INV-7')
    expect(await text(<TextField source="country" format="country" />)).toBe('Belgium')
    expect(await text(<TextField source="country" format="country" locales="nl" />)).toBe('België')
    expect(await text(<TextField source="currency" format="currencySign" />)).toBe('€')
  })

  it("writes a number with the document's locale, or its own", async () => {
    expect(await text(<NumberField source="total" />)).toBe('1,234.5')
    expect(await text(<NumberField source="total" locales="nl-BE" options={{ style: 'currency', currency: 'EUR' }} />)).toBe('€\u00a01.234,50')
  })

  it('writes a date, and a range of two', async () => {
    expect(await text(<DateField source="issued_on" options={{ dateStyle: 'long', timeZone: 'UTC' }} />)).toBe('19 October 2026')
    const range = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } as const
    expect(await text(<DateRangeField source="starts" to="ends" options={range} sameYear={{ day: 'numeric', month: 'short', timeZone: 'UTC' }} />)).toBe('1 Oct – 31 Oct 2026')
  })

  it('writes the one end a range has, and its emptyText only when it has neither', async () => {
    const options = { dateStyle: 'long', timeZone: 'UTC' }
    expect(await text(<DateRangeField source="missing" to="ends" options={options} emptyText="No dates" />)).toBe('31 October 2026')
    expect(await text(<DateRangeField source="missing" to="notes" options={options} emptyText="No dates" />)).toBe('No dates')
  })

  it('writes a value through a relation, at either end of a range too', async () => {
    expect(await text(<TextField source="client_id.name" emptyText="No client" />)).toBe('Ada')
    const options = { dateStyle: 'long', timeZone: 'UTC' } as const
    expect(await text(<DateRangeField source="missing" to="plan_id.ends" options={options} />)).toBe('31 December 2026')
  })

  it('writes the emptyText of a field with no value', async () => {
    expect(await text(<TextField source="notes" emptyText="No notes" />)).toBe('No notes')
    expect(await text(<NumberField source="discount" />)).toBe('')
  })

  it('refuses a time relative to the drawing', async () => {
    await expect(text(<DateField source="issued_on" format="relative" />)).rejects.toThrow('A document writes no relative time')
  })
})
