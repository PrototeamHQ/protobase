import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pdfText } from '../../../test-support/pdf-text'
import { as } from '../../../test-support/server'
import { createInvoicesApp, invoicePdf } from './route/invoices-app'
import { document } from '../src/document'

let fixture: Awaited<ReturnType<typeof createInvoicesApp>>
beforeEach(async () => {
  fixture = await createInvoicesApp()
})
afterEach(() => fixture.close())

const clerk = as(undefined, 'clerk')

describe('GET /api/v1/<resource>/<key>/<document>', () => {
  it("draws the record's document, while a list under the record keeps its address", async () => {
    const drawn = await fixture.app.request('/api/v1/invoices/1/pdf', { headers: clerk })
    expect(drawn.status).toBe(200)
    expect(drawn.headers.get('content-type')).toBe('application/pdf')
    expect(drawn.headers.get('content-disposition')).toBe(`inline; filename="INV-1.pdf"; filename*=UTF-8''INV-1.pdf`)
    expect(pdfText(new Uint8Array(await drawn.arrayBuffer()))).toBe('Invoice INV-1BikeLock')

    const lines = await fixture.app.request('/api/v1/invoices/1/invoice_lines', { headers: clerk })
    expect(lines.status).toBe(200)
    expect((await lines.json()).items.map((line: { description: string }) => line.description)).toEqual(['Bike', 'Lock'])
  })

  it('refuses at start a document named as a resource, whose address its list already is', async () => {
    const named = document('invoice_lines', invoicePdf.toModel().tree)
    await expect(createInvoicesApp([named])).rejects.toThrow('Document "invoice_lines" of invoices: its name is the name of a resource')
  })

  it('serves the file its stored field holds once it holds one, in place of a drawing', async () => {
    const stored = new TextEncoder().encode('%PDF-1.4\n% issued copy\n')
    const uploaded = await fixture.app.request('/api/v1/invoices:upload?field=pdf&name=issued.pdf', { method: 'POST', headers: { ...clerk, 'content-type': 'application/pdf' }, body: stored })
    expect(uploaded.status).toBe(201)
    const { value } = await uploaded.json()
    const saved = await fixture.app.request('/api/v1/invoices/1', { method: 'PATCH', headers: { ...clerk, 'content-type': 'application/json', 'if-match': '*' }, body: JSON.stringify({ pdf: value }) })
    expect(saved.status).toBe(200)

    const served = await fixture.app.request('/api/v1/invoices/1/pdf', { headers: clerk })
    expect(served.status).toBe(200)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(stored)
    expect(served.headers.get('content-disposition')).toBe(`inline; filename="INV-1.pdf"; filename*=UTF-8''INV-1.pdf`)
  })

  it('redirects to the file elsewhere its stored field holds, and draws nothing in place of one that is gone', async () => {
    const pdf = 'https://files.example.com/issued.pdf'
    const saved = await fixture.app.request('/api/v1/invoices/1', { method: 'PATCH', headers: { ...clerk, 'content-type': 'application/json', 'if-match': '*' }, body: JSON.stringify({ pdf }) })
    expect(saved.status).toBe(200)
    const served = await fixture.app.request('/api/v1/invoices/1/pdf', { headers: clerk })
    expect([served.status, served.headers.get('location')]).toEqual([302, pdf])

    await fixture.db.updateTable('invoices').set({ pdf: 'removed:_/issued.pdf' }).execute()
    expect((await fixture.app.request('/api/v1/invoices/1/pdf', { headers: clerk })).status).toBe(404)
  })

  it('answers 404 to a caller who may not read the record, as for a record or document there is none of', async () => {
    for (const [address, headers] of [['/api/v1/invoices/1/pdf', as(undefined, 'visitor')], ['/api/v1/invoices/2/pdf', clerk], ['/api/v1/invoices/1/quote', clerk]] as const) {
      const response = await fixture.app.request(address, { headers })
      expect(response.status, address).toBe(404)
    }
  })
})
