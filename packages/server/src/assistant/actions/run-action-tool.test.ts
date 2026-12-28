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
    expect(await run({ action: 'send', inputs: { to: 'ap@acme.example' } }, refusing)).toEqual({ error: 'invalid-recipient', message: 'Refused', errors: [{ input: 'to', label: 'To', message: 'This address bounced' }], ran: [] })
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

  it('refuses a default that comes from a read unless the client answers it, so the person approves what goes out', async () => {
    const setup = actionContext(preview)
    expect(await run({ action: 'send' }, setup)).toEqual({ error: 'invalid-input', message: 'Some answers are refused; nothing ran.', errors: [{ input: 'to', label: 'To', message: 'Answer To: its default comes from the record or a read' }] })
    expect(setup.context.approve).not.toHaveBeenCalled()
  })

  it("answers each dialog of a flow apart, and walks a later dialog only after the calls before it ran", async () => {
    const setup = actionContext({ reservation: { ok: true, value: { owners: ['bo'] } }, reserve: { ok: true, value: { reserved: true } }, transfer: { ok: true, value: { moved: true } } })
    const answers = { pick_owner: { owner: 'ann' }, confirm_owner: { owner: 'bo' } }
    expect(await run({ action: 'transfer', inputs: answers }, setup)).toEqual({ ran: [{ call: 'reserve', answer: { reserved: true } }, { call: 'transfer', answer: { moved: true } }] })
    expect(setup.call.mock.calls.map(([name]) => name).slice(-3)).toEqual(['reserve', 'reservation', 'transfer'])
    expect(setup.call).toHaveBeenCalledWith('reserve', { method: 'POST', body: { owner: 'ann' } })
    expect(setup.call).toHaveBeenLastCalledWith('transfer', { method: 'POST', body: { owner: 'bo' } })
    expect(setup.context.approve).toHaveBeenCalledWith(expect.objectContaining({ fields: [{ label: 'Pick an owner › Owner', value: 'Ann' }, { label: 'Confirm › Owner', value: 'bo' }] }))
  })

  it("clears an earlier dialog's answer that a later dialog asks for again and leaves unanswered, as the browser's form does", async () => {
    const setup = actionContext({ reservation: { ok: true, value: { owners: ['bo'] } } })
    await run({ action: 'transfer', inputs: { pick_owner: { owner: 'ann', note: 'urgent' }, confirm_owner: { owner: 'bo' } } }, setup)
    expect(setup.call).toHaveBeenLastCalledWith('transfer', { method: 'POST', body: { owner: 'bo' } })
  })

  it('refuses answers to a flow that opens no dialog, and runs it without', async () => {
    const setup = actionContext()
    expect(await run({ action: 'refresh', inputs: { typo: 'x' } }, setup)).toEqual({ error: 'invalid-input', message: 'Some answers are refused; nothing ran.', errors: [{ input: 'typo', message: 'typo is no input of this action' }] })
    expect(await run({ action: 'refresh' }, setup)).toEqual({ ran: [{ call: 'refresh', answer: null }] })
  })

  it('returns where a flow goes, from the answer of a named call before it, and refuses a place that is no https: or mailto: URL or path of the app', async () => {
    const going = actionContext({ 'portal-link': { ok: true, value: { url: 'https://portal.example/s/abc' } } })
    expect(await run({ action: 'portal' }, going)).toEqual({ ran: [{ call: 'portal-link', answer: { url: 'https://portal.example/s/abc' } }], go: 'https://portal.example/s/abc', new_tab: true })
    const mailing = actionContext({ 'portal-link': { ok: true, value: { url: 'mailto:ann@shop.example?subject=Portal' } } })
    expect(await run({ action: 'portal' }, mailing)).toMatchObject({ go: 'mailto:ann@shop.example?subject=Portal' })
    for (const url of ['javascript:alert(1)', 'tel:+3112345678']) {
      const refused = actionContext({ 'portal-link': { ok: true, value: { url } } })
      expect(await run({ action: 'portal' }, refused)).toMatchObject({ error: 'go-refused', ran: [{ call: 'portal-link' }] })
    }
  })

  it('stops a flow at a later dialog that refuses its answers, saying which calls ran', async () => {
    const setup = actionContext({ reservation: { ok: true, value: { owners: ['bo'] } }, reserve: { ok: true, value: null } })
    expect(await run({ action: 'transfer', inputs: { pick_owner: { owner: 'ann' }, confirm_owner: { owner: 'cy' } } }, setup)).toEqual({
      error: 'invalid-input',
      message: 'Some answers are refused',
      errors: [{ input: 'owner', label: 'Owner', message: 'Owner takes one of its choices' }],
      ran: [{ call: 'reserve', answer: null }],
    })
  })

  it('checks the condition on the record as it is now', async () => {
    expect(await run({ action: 'pay', inputs: { note: 'Paid' } })).toEqual({ error: 'does-not-apply', message: 'Mark paid does not apply to this record; nothing ran.', errors: [] })
  })

  it('writes an update with its answers and the ETag the record was read with', async () => {
    const setup = actionContext({}, { id: 7, number: 'F-7', status: 'open' })
    expect(await run({ action: 'pay', inputs: { note: 'By card' } }, setup)).toEqual({ ran: 'pay', etag: '"v2"' })
    expect(setup.records.update).toHaveBeenCalledWith('invoices', 7, { status: 'paid', summary: 'By card' }, { etag: '"v1"' })
  })

  it('creates the record of a create action with its checked answers, as the server runs it, after the user approves', async () => {
    const setup = actionContext()
    expect(await run({ action: 'credit', inputs: {} }, setup)).toEqual({ error: 'invalid-input', message: 'Some answers are refused; nothing ran.', errors: [{ input: 'reason', label: 'Reason', message: expect.any(String) }] })
    expect(await run({ action: 'credit', inputs: { reason: 'Damaged' } }, setup)).toEqual({ ran: 'credit', created: 'credit_notes', record: { id: 9 } })
    expect(setup.actions.create).toHaveBeenCalledExactlyOnceWith('invoices', 7, 'credit', { reason: 'Damaged' })
    expect(setup.context.approve).toHaveBeenCalledWith(expect.objectContaining({ fields: [{ label: 'Reason', value: 'Damaged' }] }))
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
    expect(setup.actions.generate).toHaveBeenCalledWith('invoices', 7, 'summarize', '"v1"')
    expect(await run({ action: 'open_site' })).toEqual({ link: { href: 'https://pay.example/F-7' } })
    expect(await run({ action: 'remove' }, actionContext(), { resources: ['orders'] })).toEqual({ error: 'forbidden', message: 'Writes over MCP reach only orders, not invoices; nothing was written.' })
  })

  it('creates no record of a resource outside the ones writes reach, though the action sits on one inside', async () => {
    const setup = actionContext()
    expect(await run({ action: 'credit', inputs: { reason: 'Damaged' } }, setup, { resources: ['invoices'] })).toEqual({ error: 'forbidden', message: 'Writes over MCP reach only invoices, not credit_notes; nothing was written.' })
    expect(setup.actions.create).not.toHaveBeenCalled()
  })

  it('runs no flow whose targeted function acts on a resource outside the ones writes reach', async () => {
    const setup = actionContext({ reservation: { ok: true, value: { owners: ['bo'] } } })
    const transfer = { action: 'transfer', inputs: { pick_owner: { owner: 'ann' }, confirm_owner: { owner: 'bo' } } }
    expect(await run(transfer, setup, { resources: ['invoices'] })).toEqual({ error: 'forbidden', message: 'Writes over MCP reach only invoices, not owners; nothing was written.' })
    expect(setup.call).not.toHaveBeenCalled()
    expect(setup.context.approve).not.toHaveBeenCalled()
    expect(await run(transfer, setup, { resources: ['invoices', 'owners'] })).toMatchObject({ ran: [{ call: 'reserve' }, { call: 'transfer' }] })
    expect(await run({ action: 'refresh' }, setup, { resources: ['invoices'] })).toMatchObject({ ran: [{ call: 'refresh' }] })
  })
})
