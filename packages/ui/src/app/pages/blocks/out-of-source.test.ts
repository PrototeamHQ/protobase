import { describe, expect, it } from 'vitest'
import { outOfSource } from './out-of-source'

const billing = { url: 'https://billing.example.com/api/v1', label: 'Billing', resources: ['invoices', 'payments'] }

describe('outOfSource', () => {
  it("lets a source's content lead to the resources the app draws from that source", () => {
    expect(outOfSource(billing, { kind: 'record', resource: 'invoices', key: 7 })).toBeUndefined()
    expect(outOfSource(billing, { kind: 'list', resource: 'payments' })).toBeUndefined()
  })

  it("names a resource the app does not draw from the source, though the app has one of that name", () => {
    expect(outOfSource(billing, { kind: 'record', resource: 'customers', key: 12 })).toBe('customers')
    expect(outOfSource(billing, { kind: 'create', resource: 'customers' })).toBe('customers')
  })

  it("names a page, which is the app's own", () => {
    expect(outOfSource(billing, { kind: 'page', page: 'overview' })).toBe('overview')
  })

  it("lets the app's own content lead anywhere", () => {
    expect(outOfSource(undefined, { kind: 'record', resource: 'customers', key: 12 })).toBeUndefined()
    expect(outOfSource(undefined, { kind: 'page', page: 'overview' })).toBeUndefined()
  })
})
