import { describe, expect, it } from 'vitest'
import { flowBody, flowStepErrors, goTarget, goText } from './flow-steps'
import { actions as a } from './view-actions'

describe('a go step in place of the page', () => {
  it('goes to a place in the app, in this tab', () => {
    expect(flowStepErrors([{ call: 'start', name: 'start' }, { go: { kind: 'page', page: 'promote', params: { promotion: '{{@data.start.id}}' } }, replace: true }])).toEqual([])
    expect(flowStepErrors([{ go: 'https://example.com', replace: true }])[0]).toContain('replace goes in place of this page to a place in the app')
    expect(flowStepErrors([{ go: { kind: 'page', page: 'promote' }, replace: true, newTab: true }])[0]).toContain('keep one')
  })

  it('loads a place in the app in full with reload, in this tab', () => {
    expect(flowStepErrors([{ switchOrganization: '{{organization_id}}' }, { go: { kind: 'page', page: 'dashboard' }, reload: true }])).toEqual([])
    expect(flowStepErrors([{ go: { kind: 'page', page: 'dashboard' }, reload: true, replace: true }])).toEqual([])
    expect(flowStepErrors([{ go: { kind: 'page', page: 'dashboard' }, reload: true, newTab: true }])[0]).toContain('keep one')
    expect(flowStepErrors([{ go: 'https://example.com', reload: true }])[0]).toContain('loads in full already')
    expect(flowStepErrors([{ go: { kind: 'page', page: 'dashboard' }, reload: 'yes' } as never])[0]).toContain('"reload" is true or false')
  })

  it('keeps that it is quiet, a flow that ends without the done toast', () => {
    expect(a.flow('rename', { label: 'Rename', quiet: true, steps: [{ call: 'rename' }] }).quiet).toBe(true)
  })

  it('keeps that it ends by loading the page in full, which a go step cannot end too', () => {
    expect(a.flow('cancel_plan', { label: 'Cancel plan', reload: true, steps: [{ call: 'cancel-plan' }] }).reload).toBe(true)
    expect(a.flow('cancel_plan', { label: 'Cancel plan', steps: [{ call: 'cancel-plan' }] })).not.toHaveProperty('reload')
    expect(() => a.flow('cancel_plan', { label: 'Cancel plan', reload: true, steps: [{ call: 'cancel-plan' }, { go: { kind: 'page', page: 'plans' } }] })).toThrow('keep one')
  })
})

describe('flow actions', () => {
  const steps = [{ dialog: 'send_invoice' }, { call: 'send-invoice', body: { id: '{{id}}', from: '{{@form.from}}', number: '{{@data.preview.number}}' } }]

  it('keeps its steps, mailbox and condition', () => {
    expect(a.flow('send_invoice', { label: 'Send', icon: 'send', mailbox: true, when: "status = 'draft'", steps })).toEqual({
      name: 'send_invoice',
      label: 'Send',
      icon: 'send',
      bulk: false,
      when: "status = 'draft'",
      run: { kind: 'flow', steps },
      mailbox: true,
    })
  })

  it('refuses no steps, a step of another shape, a slot that is no path and a dialog read before any dialog', () => {
    expect(flowStepErrors([])).toEqual(['a flow takes at least one step'])
    expect(flowStepErrors([{ dialog: '' }])).toEqual(["step 1: a dialog step is { dialog: '<name>', buttons?, when? }"])
    expect(flowStepErrors([{ call: 'f', go: 1 } as never])).toEqual(["step 1: a step is { dialog: '<name>', buttons?, when? }, { call: '<function>', body?, name?, when?, failed? }, { switchOrganization } or { go, newTab?, replace?, reload? }"])
    expect(flowStepErrors([{ call: 'f', body: { a: '{{a b}}' } }])).toEqual(['step 1: "{{a b}}" holds no path; write a field\'s name, @form.<input> or @data.<name>.<key>'])
    expect(flowStepErrors([{ call: 'f', body: { from: '{{@form.from}}' } }])).toEqual(['step 1: "{{@form.from}}" reads a dialog, and no dialog step comes before this call'])
    expect(() => a.flow('x', { label: 'X', steps: [] })).toThrow('Action "x": a flow takes at least one step')
  })

  it("takes buttons beside a dialog's own, each with its text and calls, whose bodies' slots it fills", () => {
    const test = { label: 'Send test email', calls: [{ call: 'test-mail', body: { host: '{{@form.host}}', password: '{{@form.password}}' } }] }
    expect(flowStepErrors([{ dialog: 'mail', buttons: [test] }, { call: 'set-mail', body: { host: '{{@form.host}}' } }])).toEqual([])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ ...test, ran: 'The server took the test email.' }] }, { call: 'set-mail' }])).toEqual([])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ ...test, ran: 3 } as never] }]).join('\n')).toMatch(/ran\?, refused\?, sending\?/)
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ ...test, sending: 'Sending…', failure: 'line', place: 'start' }] }, { call: 'set-mail' }])).toEqual([])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ ...test, place: 'end' } as never] }]).length).toBe(1)
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: '', calls: [{ call: 'x' }] }] }])).toEqual(["step 1: button 1: a dialog's button is { label, calls: [{ call: '<function>', body?, name? }], ran?, refused?, sending?, failure?: 'line', place?: 'start', checks?: false }"])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: 'Test', calls: [] }] }])).toEqual(["step 1: button 1 \"Test\": a dialog's button is { label, calls: [{ call: '<function>', body?, name? }], ran?, refused?, sending?, failure?: 'line', place?: 'start', checks?: false }, with at least one call"])
    // A named call's answer is what the button's own lines read, such as a test the server took yet refused
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: 'Test', calls: [{ call: 'test-mail', name: 'test' }], ran: [{ text: 'On its way.' }], refused: [{ when: '@data.test.delivered = false', text: '{{@data.test.error}}' }] }] }, { call: 'set-mail' }])).toEqual([])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: 'Test', calls: [{ call: 'x', name: 3 } as never] }] }])).toEqual(["step 1: button 1 \"Test\": a dialog's button is { label, calls: [{ call: '<function>', body?, name? }], ran?, refused?, sending?, failure?: 'line', place?: 'start', checks?: false }"])
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: 'Test', calls: [{ call: 'x' }], refused: [{ text: 'x', why: 'y' }] } as never] }]).length).toBe(1)
    expect(flowStepErrors([{ dialog: 'mail', buttons: [{ label: 'Test', calls: [{ call: 'x', body: { a: '{{a b}}' } }] }] }])).toEqual(['step 1: "{{a b}}" holds no path; write a field\'s name, @form.<input> or @data.<name>.<key>'])
  })

  it('takes a switch of organization before a go step, its id from the record or a call before it', () => {
    expect(flowStepErrors([{ switchOrganization: '{{organization_id}}' }, { go: { kind: 'record', resource: 'apps', key: '{{app_id}}' } }])).toEqual([])
    expect(flowStepErrors([{ switchOrganization: '' }])).toEqual(["step 1: a switch step is { switchOrganization: '{{organization_id}}' }, the organization's id"])
    expect(flowStepErrors([{ switchOrganization: '{{@data.ticket.organization}}' }])).toEqual(['step 1: "{{@data.ticket.organization}}" reads a dialog or a named call, and neither comes before this step'])
  })

  it('takes a go step last, its URL from a named call before it or an https: one, or an address', () => {
    expect(flowStepErrors([{ call: 'sign-in-link', name: 'signin' }, { go: '{{@data.signin.url}}', newTab: true }])).toEqual([])
    expect(flowStepErrors([{ go: 'https://pay.example.com/checkout?id={{id}}' }])).toEqual([])
    expect(flowStepErrors([{ go: { kind: 'record', resource: 'orders', key: '{{id}}' } }])).toEqual([])
  })

  it('refuses a go step that is not last, a fixed URL that is no https: one, and an answer no named call before it gives', () => {
    expect(flowStepErrors([{ go: 'https://example.com' }, { call: 'f' }])).toEqual(['step 1: a go step ends the flow, so it comes last'])
    expect(flowStepErrors([{ go: 'javascript:alert(1)' }])).toEqual([`step 1: go "javascript:alert(1)" is no https: or mailto: URL; a place in the app goes as an address, such as { kind: 'record', resource: 'orders', key: '{{@data.order.id}}' }`])
    expect(flowStepErrors([{ go: '/orders' }])[0]).toContain('is no https: or mailto: URL')
    expect(flowStepErrors([{ call: 'checkout', name: 'checkout' }, { go: '{{@data.checkout.url}}?utm=app' }])[0]).toContain('starts with a slot and goes on')
    expect(flowStepErrors([{ go: 'https://example.com', newTab: 'yes' } as never])).toEqual(['step 1: "newTab" is true or false'])
    expect(flowStepErrors([{ go: 'https://example.com', body: {} } as never])).toEqual(["step 1: a step is { dialog: '<name>', buttons?, when? }, { call: '<function>', body?, name?, when?, failed? }, { switchOrganization } or { go, newTab?, replace?, reload? }"])
    expect(flowStepErrors([{ call: 'f' }, { go: '{{@data.signin.url}}' }])).toEqual(['step 2: "{{@data.signin.url}}" reads a dialog or a named call, and neither comes before this step'])
  })

  it('refuses two calls of one name and a name that is no text', () => {
    expect(flowStepErrors([{ call: 'f', name: 'a' }, { call: 'g', name: 'a' }])).toEqual(['step 2: another call is named "a" already'])
    expect(flowStepErrors([{ call: 'f', name: '' }])).toEqual(["step 1: \"name\" names the call's answer for the steps after it, such as 'signin'"])
  })

  it("fills a go step's URL: one whole slot as it is, a slot inside longer text percent-encoded", () => {
    expect(goText('{{@data.signin.url}}', () => 'https://a.example/?x=1&y=2')).toBe('https://a.example/?x=1&y=2')
    expect(goText('https://pay.example/?ref={{name}}', () => 'a b&c')).toBe('https://pay.example/?ref=a%20b%26c')
  })

  it('goes only to an https: URL or a path of the app', () => {
    expect(goTarget('https://pay.example/c?x=1')).toEqual({ url: 'https://pay.example/c?x=1' })
    expect(goTarget('/orders/7?tab=lines#a')).toEqual({ path: '/orders/7?tab=lines#a' })
    for (const refused of ['http://pay.example', 'javascript:alert(1)', '//evil.example/x', '/\\evil.example', '/..//evil.example/x', '//', 'mailto:a@b.example', '', 7, undefined]) expect(goTarget(refused)).toBeUndefined()
  })

  it("goes to a mailto: URL too for a flow's go step, its slots percent-encoded as an https: one's, and to no other scheme", () => {
    const go = goText('mailto:{{email}}?subject=Invoice%20{{number}}', (path) => ({ email: 'ann@shop.example', number: 'INV 7&8' })[path])
    expect(go).toBe('mailto:ann%40shop.example?subject=Invoice%20INV%207%268')
    expect(goTarget(go, { mail: true })).toEqual({ url: go })
    expect(goTarget('https://pay.example/c', { mail: true })).toEqual({ url: 'https://pay.example/c' })
    expect(goTarget(go)).toBeUndefined()
    for (const refused of ['tel:+3112345678', 'sms:+3112345678', 'javascript:alert(1)', 'http://pay.example', 'data:text/html,x']) expect(goTarget(refused, { mail: true })).toBeUndefined()
    expect(flowStepErrors([{ go: 'mailto:{{email}}' }])).toEqual([])
    expect(flowStepErrors([{ go: 'tel:{{phone}}' }])[0]).toContain('is no https: or mailto: URL')
  })

  it('fills a body: a whole slot keeps its type, a slot without a value leaves its key out, text is filled as text', () => {
    const values: Record<string, unknown> = { id: 7, '@form.from': '', '@data.preview.number': '2026-001', '@form.to': undefined, '@form.note': null }
    const body = { id: '{{id}}', kind: 'send', from: '{{@form.from}}', to: '{{@form.to}}', note: '{{@form.note}}', number: '{{@data.preview.number}}', subject: 'Invoice {{@data.preview.number}}' }
    expect(flowBody(body, (path) => values[path])).toEqual({ id: 7, kind: 'send', from: '', number: '2026-001', subject: 'Invoice 2026-001' })
  })

  it('posts a null the body writes, which clears a value, and leaves out only a slot without one', () => {
    expect(flowBody({ id: '{{id}}', note: null, reason: '{{@form.reason}}', nested: { at: null } }, (path) => (path === 'id' ? 7 : undefined))).toEqual({ id: 7, note: null, nested: { at: null } })
  })

  it('leaves out an item of a list whose slot has no value, and keeps a null the list writes', () => {
    expect(flowBody({ ids: ['{{id}}', '{{@form.other}}', null] }, (path) => (path === 'id' ? 7 : undefined))).toEqual({ ids: [7, null] })
  })

  it('takes a condition on a later dialog and on a call, and refuses one on the first dialog', () => {
    expect(flowStepErrors([{ dialog: 'plans' }, { dialog: 'production', when: "@form.plan = 'pro'" }, { call: 'checkout', when: "@form.plan != 'free'" }])).toEqual([])
    expect(flowStepErrors([{ dialog: 'plans', when: "@form.plan = 'pro'" }])).toEqual(['step 1: the flow\'s first dialog always opens, so it takes no "when"'])
    expect(flowStepErrors([{ dialog: 'plans' }, { call: 'checkout', when: ' ' }])).toEqual(['step 2: "when" is a condition, such as @form.plan = \'pro\''])
  })

  it("takes how a call's failure ends the flow, and refuses one that is not words with a link and its place", () => {
    const create = { call: 'create-app', name: 'app' }
    expect(flowStepErrors([create, { call: 'connect-repo', failed: { text: '{{@data.app.name}} is created, but its repository was not connected', link: 'Open its page', to: { kind: 'record', resource: 'apps', key: '{{@data.app.id}}' } } }])).toEqual([])
    expect(flowStepErrors([create, { call: 'connect-repo', failed: { text: '' } } as never])).toEqual(['step 2: "failed" is { text, link?, to? }: the words the flow ends in when the call fails'])
    expect(flowStepErrors([create, { call: 'connect-repo', failed: { text: 'Not connected', link: 'Open it' } } as never])).toEqual(['step 2: "failed" takes a link and its place in the app together: { link, to }'])
  })
})
