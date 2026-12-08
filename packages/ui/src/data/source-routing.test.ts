import { describe, expect, it } from 'vitest'
import { createClient, type SourceRef } from '@protobase/client'
import { sourceRouting } from './source-routing'

const desk: SourceRef = { url: 'https://desk.example.com/api/v1', label: 'Service desk', resources: ['tickets', 'notes'] }
const billing: SourceRef = { url: 'https://billing.example.com/api/v1', label: 'Billing', resources: ['invoices'] }

describe('sourceRouting', () => {
  it("gives a source's resources that source's client, and the app's own none", () => {
    const clients = new Map([desk, billing].map((source) => [source, createClient({ baseUrl: source.url })]))
    const route = sourceRouting([desk, billing], (source) => clients.get(source)!)
    expect(route('tickets')).toBe(clients.get(desk))
    expect(route('notes')).toBe(clients.get(desk))
    expect(route('invoices')).toBe(clients.get(billing))
    expect(route('orders')).toBeUndefined()
  })
})
