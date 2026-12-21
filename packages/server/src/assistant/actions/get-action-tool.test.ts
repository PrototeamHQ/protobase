import { describe, expect, it } from 'vitest'
import { emailPattern } from './dialog-schema'
import { getActionTool } from './get-action-tool'
import { actionContext } from './testing/catalog'

const get = async (args: Record<string, unknown>, setup = actionContext({ 'send-preview': { ok: true, value: { number: 'F-7', email: 'ap@acme.example' } } })) => JSON.parse(await getActionTool().run({ resource: 'invoices', key: 7, ...args }, setup.context))

describe('get_action', () => {
  it("compiles a flow's dialog into the JSON Schema of its inputs, filled from the record and the reads that need no answer", async () => {
    expect(await get({ action: 'send' })).toEqual({
      name: 'send',
      label: 'Send',
      kind: 'flow',
      applies: true,
      etag: '"v1"',
      description: 'Send invoice F-7',
      input_schema: {
        type: 'object',
        properties: { to: { type: 'string', format: 'email', pattern: emailPattern, title: 'To', description: 'Its default, "ap@acme.example", comes from the record or a read: pass it, or another value.', default: 'ap@acme.example', examples: ['ap@acme.example'] } },
        required: ['to'],
        additionalProperties: false,
      },
    })
  })

  it('with ui, adds the steps, each dialog as it draws, and the answers of its reads', async () => {
    const described = await get({ action: 'send', ui: true })
    expect(described.ui.reads).toEqual({ send_invoice: { preview: { number: 'F-7', email: 'ap@acme.example' } } })
    expect(described.ui.steps[0]).toMatchObject({ dialog: 'send_invoice', tree: { type: 'Dialog', props: { title: 'Send invoice F-7' } } })
    expect(described.ui.steps[1]).toEqual({ call: 'send-invoice', body: { id: '{{id}}', to: '{{@form.to}}', number: '{{@data.preview.number}}' } })
  })

  it("names a read that fails, an update's inputs and the fields it sets, and a browser action as running there only", async () => {
    const failing = actionContext({ 'send-preview': { ok: false, slug: 'not-found', message: 'No such invoice', errors: [] } })
    expect((await get({ action: 'send' }, failing)).read_errors).toEqual([{ read: 'preview', error: 'not-found', message: 'No such invoice' }])
    expect(await get({ action: 'pay' }, actionContext({}, { id: 7, status: 'open' }))).toMatchObject({ kind: 'update', applies: true, sets: ['status', 'summary'], input_schema: { required: ['note'] } })
    expect(await get({ action: 'credit' })).toMatchObject({ kind: 'create', applies: true, creates: 'credit_notes', sets: ['invoice_id', 'reason'], input_schema: { required: ['reason'] } })
    expect(await get({ action: 'print' })).toMatchObject({ kind: 'browser', runs: 'browser' })
    expect(await get({ action: 'open_site' })).toMatchObject({ kind: 'link', link: { href: 'https://pay.example/F-7' } })
  })

  it('names a link by the host it opens, as the record shows it', async () => {
    expect(await get({ action: 'view_site' }, actionContext({}, { id: 7, status: 'draft', website: 'https://www.acme.example/' }))).toMatchObject({ label: 'View on acme.example', link: { href: 'https://www.acme.example/' } })
  })

  it("answers a flow with several dialogs by dialog", async () => {
    const schema = (await get({ action: 'transfer' }, actionContext({ reservation: { ok: true, value: { owners: ['bo'] } } }))).input_schema
    expect(Object.keys(schema.properties)).toEqual(['pick_owner', 'confirm_owner'])
    expect(schema.properties.pick_owner).toMatchObject({ title: 'Pick an owner', properties: { owner: { enum: ['ann', 'bo'] } }, required: ['owner'] })
  })

  it("says when the action does not apply to the record, and refuses one the caller may not run", async () => {
    expect(await get({ action: 'pay' })).toMatchObject({ applies: false, reason: 'Mark paid does not apply to this record' })
    expect(await get({ action: 'archive' })).toEqual({ error: 'not-found', message: 'No action archive you may run on invoices; describe_resource lists them.' })
  })
})
