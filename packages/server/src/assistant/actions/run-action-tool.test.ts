import { describe, expect, it } from 'vitest'
import { runActionTool } from './run-action-tool'
import { actionContext } from './testing/catalog'

const preview = { 'send-preview': { ok: true as const, value: { number: 'F-7', email: 'ap@acme.example' } } }

const run = async (args: Record<string, unknown>, setup = actionContext(preview), limits = {}) => JSON.parse(await runActionTool(limits).run({ resource: 'invoices', key: 7, ...args }, setup.context))

describe('run_action', () => {
  it("runs a flow's calls after the user approves, each body filled from the record, the answers and the reads", async () => {
    const setup = actionContext({ ...preview, 'send-invoice': { ok: true, value: { sent: true } } })
    expect(await run({ action: 'send', inputs: { to: 'billing@acme.example' } }, setup)).toEqual({ ran: [{ call: 'send-invoice', answer: { sent: true } }] })
    expect(setup.call).toHaveBeenLastCalledWith('send-invoice', { method: 'POST', body: { id: 7, to: 'billing@acme.example', number: 'F-7' } })
    expect(setup.context.approve).toHaveBeenCalledWith({ title: 'Send on Invoice #7 "F-7"?', fields: [{ label: 'To', value: 'billing@acme.example' }], approveLabel: 'Send', rejectLabel: 'Cancel' })
  })

  it("returns the problem a function refuses with, each error under the input it names, and runs nothing after it", async () => {
    const refusing = actionContext({ ...preview, 'send-invoice': { ok: false, slug: 'invalid-recipient', message: 'Refused', errors: [{ field: 'to', code: 'bounced', message: 'This address bounced' }] } })
    expect(await run({ action: 'send' }, refusing)).toEqual({ error: 'invalid-recipient', message: 'Refused', errors: [{ input: 'to', label: 'To', message: 'This address bounced' }], ran: [] })
  })

  it('refuses answers the dialog refuses before asking, and runs nothing', async () => {
    const setup = actionContext(preview)
    expect(await run({ action: 'send', inputs: { to: 'nobody', cc: 'x' } }, setup)).toEqual({
      error: 'invalid-input',
      message: 'Some answers are refused; nothing ran.',
      errors: [{ input: 'cc', message: 'cc is no input of this action' }, { input: 'to', label: 'To', message: 'Enter one email address, such as name@example.com' }],
    })
    expect(setup.context.approve).not.toHaveBeenCalled()
  })

  it('checks the condition on the record as it is now, and refuses a browser action', async () => {
    expect(await run({ action: 'pay', inputs: { note: 'Paid' } })).toEqual({ error: 'does-not-apply', message: 'Mark paid does not apply to this record; nothing ran.', errors: [] })
    expect(await run({ action: 'print' })).toEqual({ error: 'runs-in-browser', message: 'Print runs in the app only, in the browser; nothing ran.', errors: [] })
  })

  it('writes an update with its answers and the ETag the record was read with', async () => {
    const setup = actionContext({}, { id: 7, number: 'F-7', status: 'open' })
    expect(await run({ action: 'pay', inputs: { note: 'By card' } }, setup)).toEqual({ ran: 'pay', etag: '"v2"' })
    expect(setup.records.update).toHaveBeenCalledWith('invoices', 7, { status: 'paid', summary: 'By card' }, { etag: '"v1"' })
  })

  it("asks before a danger with its question and that it cannot be undone, and deletes nothing when declined", async () => {
    const setup = actionContext()
    setup.context.approve.mockResolvedValueOnce('rejected')
    expect(await runActionTool().run({ resource: 'invoices', key: 7, action: 'remove' }, setup.context)).toBe('The user did not approve this action (rejected); nothing ran.')
    expect(setup.context.approve).toHaveBeenCalledWith({ title: 'Delete on Invoice #7 "F-7"?', body: 'Delete this invoice?\n\nThis cannot be undone.', tone: 'danger', approveLabel: 'Delete', rejectLabel: 'Cancel' })
    expect(setup.records.delete).not.toHaveBeenCalled()
  })

  it('runs an AI action, returns a link unasked, and keeps to the resources writes reach', async () => {
    const setup = actionContext()
    expect(await run({ action: 'summarize' }, setup)).toEqual({ ran: 'summarize', etag: '"v2"' })
    expect(setup.actions.generate).toHaveBeenCalledWith('invoices', 7, 'summarize')
    expect(await run({ action: 'open_site' })).toEqual({ link: { href: 'https://pay.example/F-7' } })
    expect(await run({ action: 'remove' }, actionContext(), { resources: ['orders'] })).toEqual({ error: 'forbidden', message: 'Writes over MCP reach only orders, not invoices; nothing was written.' })
  })
})
