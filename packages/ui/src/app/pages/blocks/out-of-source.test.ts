import { describe, expect, it } from 'vitest'
import { leadsOutOfSource } from './out-of-source'

const billing = { url: 'https://billing.example.com/api/v1', label: 'Billing', resources: ['invoices', 'payments'] }

describe('leadsOutOfSource', () => {
  it("lets a source's content lead to the resources the app draws from that source", () => {
    expect(leadsOutOfSource(billing, { kind: 'record', resource: 'invoices', key: 7 })).toBe(false)
    expect(leadsOutOfSource(billing, { kind: 'list', resource: 'payments' })).toBe(false)
  })

  it('finds a resource the app does not draw from the source, though the app has one of that name', () => {
    expect(leadsOutOfSource(billing, { kind: 'record', resource: 'customers', key: 12 })).toBe(true)
    expect(leadsOutOfSource(billing, { kind: 'create', resource: 'customers' })).toBe(true)
  })

  it("finds a page, which is the app's own", () => {
    expect(leadsOutOfSource(billing, { kind: 'page', page: 'overview' })).toBe(true)
  })

  it("lets the app's own content lead anywhere, to a resource /meta does not have too, which shows Not found", () => {
    expect(leadsOutOfSource(undefined, { kind: 'record', resource: 'customers', key: 12 })).toBe(false)
    expect(leadsOutOfSource(undefined, { kind: 'record', resource: 'ghosts', key: 1 })).toBe(false)
    expect(leadsOutOfSource(undefined, { kind: 'page', page: 'overview' })).toBe(false)
  })
})
