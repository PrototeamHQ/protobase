import { describe, expect, it } from 'vitest'
import { createClient, type SourceRef } from '@protobase/client'
import { sourceRouting, textsRouting } from './source-routing'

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

describe('textsRouting', () => {
  const own = { locale: 'en', messages: { 'send.title': 'Send order', done: 'Finished' } }
  const deskTexts = { locale: 'en', messages: { 'send.title': 'Send reply' } }
  const route = textsRouting([desk, billing], own, (source) => (source === desk ? deskTexts : undefined))

  it("gives a source's resources only that source's texts, a key the app also has included", () => {
    expect(route('tickets')).toBe(deskTexts)
    expect(route('notes')).toBe(deskTexts)
  })

  it("gives a source's resources no texts while the source has none, never the app's", () => {
    expect(route('invoices')).toBeUndefined()
  })

  it("gives the app's own resources only the app's texts", () => {
    expect(route('orders')).toBe(own)
  })
})
