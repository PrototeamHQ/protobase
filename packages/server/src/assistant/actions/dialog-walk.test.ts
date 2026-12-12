import type { LayoutChild, LayoutNode, LayoutValue } from '@protobase/layout'
import { describe, expect, it, vi } from 'vitest'
import { settledDefaults, walkDialog, type DialogRead } from './dialog-walk'

const node = (type: string, props: Record<string, LayoutValue> = {}, ...children: LayoutChild[]): LayoutNode => ({ type, props, children })
const trans = (i18nKey: string, values?: Record<string, LayoutValue>) => node('Trans', { i18nKey, ...(values && { values }) })
const texts = { locale: 'nl', messages: { 'send.title': 'Factuur {number} versturen', 'send.from': 'Van' } }

// A send dialog: a preview that reads the record only, and a check that reads the chosen sender
const sendInvoice = node(
  'Dialog',
  { title: trans('send.title', { number: '{{number}}' }), description: 'To {{customer}}' },
  node('FunctionData', { name: 'preview', function: 'send-preview', query: { id: '{{id}}' } }, node('Select', { name: 'from', label: trans('send.from'), choices: '{{senders}}', value: '{{from}}', required: true }), 'Subject: {{subject}}'),
  node('FunctionData', { name: 'check', function: 'sender-check', query: { from: '{{@form.from}}' } }, node('Input', { name: 'note', label: 'Note for {{name}}', defaultValue: 'Re: {{@data.preview.subject}}' })),
  node('Show', { when: "kind = 'b2b'", fallback: node('Input', { name: 'reason', label: 'Why not business', required: true }) }, node('Input', { name: 'vat', label: 'VAT number', required: true })),
  node('Show', { when: '@form.cc != ""' }, node('FunctionData', { name: 'copy', function: 'copy-check', query: { cc: '{{@form.cc}}' } })),
  node('Input', { name: 'cc', label: 'Copy to', type: 'email', defaultValue: 'books@shop.example' }),
)

const answers: Record<string, unknown> = {
  'send-preview': { senders: [{ id: 'ann@shop.example', name: 'Ann' }, 'sales@shop.example'], from: 'sales@shop.example', subject: 'Invoice F-7' },
  'sender-check': { name: 'Ann' },
  'copy-check': { ok: true },
}
const reader = () => vi.fn<DialogRead>(async (fn) => ({ ok: true, value: answers[fn] }))
const record = { id: 7, number: 'F-7', customer: 'ACME', kind: 'b2b' }

describe('walkDialog', () => {
  it("fills what the record and the reads that need no answer give, in the reader's language, and keeps the other slots", async () => {
    const read = reader()
    const walked = await walkDialog(sendInvoice, { record, data: {} }, read, texts)

    expect(read).toHaveBeenCalledExactlyOnceWith('send-preview', { id: '7' })
    expect(walked.tree.props).toMatchObject({ title: 'Factuur F-7 versturen', description: 'To ACME' })
    expect(walked.tree.children[0]).toMatchObject({ children: [{ type: 'Select' }, 'Subject: Invoice F-7'] })
    expect(walked.inputs).toEqual([
      { name: 'from', block: 'Select', type: 'text', label: 'Van', required: true, settled: true, choices: [{ id: 'ann@shop.example', name: 'Ann' }, { id: 'sales@shop.example', name: 'sales@shop.example' }], shows: 'sales@shop.example', when: [] },
      { name: 'note', block: 'Input', type: 'text', label: 'Note for {{name}}', required: false, default: 'Re: Invoice F-7', settled: false, when: [] },
      { name: 'reason', block: 'Input', type: 'text', label: 'Why not business', required: true, settled: true, when: [], hidden: true },
      { name: 'vat', block: 'Input', type: 'text', label: 'VAT number', required: true, settled: true, when: [] },
      { name: 'cc', block: 'Input', type: 'email', label: 'Copy to', required: false, default: 'books@shop.example', settled: true, when: [] },
    ])
    expect(walked.data).toEqual({ preview: answers['send-preview'] })
  })

  it("asks what a Show's fallback holds while its condition does not hold, and nothing it guards", async () => {
    const walked = await walkDialog(sendInvoice, { record: { ...record, kind: 'b2c' }, data: {} }, reader())
    expect(walked.inputs.filter((input) => !input.hidden).map((input) => input.name)).toEqual(['from', 'note', 'reason', 'cc'])
  })

  it('with the answers, makes the reads that draw with them, and none a Show hides', async () => {
    const read = reader()
    const walked = await walkDialog(sendInvoice, { record, form: { from: 'ann@shop.example', cc: '' }, data: {} }, read)
    expect(read.mock.calls.map(([fn]) => fn)).toEqual(['send-preview', 'sender-check'])
    expect(walked.inputs[1]).toMatchObject({ label: 'Note for Ann' })
  })

  it('marks a default a read that waits for an answer fills as not known yet', async () => {
    const tree = node('Dialog', { title: 'Send' }, node('FunctionData', { name: 'kind', function: 'kind', query: { kind: '{{@form.kind}}' } }, node('Input', { name: 'to', label: 'To', type: 'email', defaultValue: '{{email}}' })))
    expect((await walkDialog(tree, { record, data: {} }, reader())).inputs[0]).toMatchObject({ name: 'to', settled: false, waits: true })
  })

  it('names a read that answers with a problem, and keeps the slots of what it holds', async () => {
    const read = vi.fn<DialogRead>(async () => ({ ok: false, slug: 'not-found', message: 'No invoice', errors: [] }))
    const walked = await walkDialog(sendInvoice, { record, data: {} }, read)
    expect(walked.failed).toEqual([{ read: 'preview', answer: { ok: false, slug: 'not-found', message: 'No invoice', errors: [] } }])
    expect(walked.inputs[0]).not.toHaveProperty('choices')
  })

  it("asks a Switch's first Match that holds, waits on one it cannot tell about, and asks its fallback while none holds", async () => {
    const tree = node(
      'Dialog',
      { title: 'Plan' },
      node('Switch', { fallback: node('Input', { name: 'other', label: 'Other' }) }, node('Match', { when: "plan = 'pro'" }, node('Input', { name: 'seats', label: 'Seats' })), node('Match', { when: '@form.trial = "yes"' }, node('Input', { name: 'days', label: 'Days' }))),
    )
    const asked = async (plan: string) => (await walkDialog(tree, { record: { plan }, data: {} }, reader())).inputs.map(({ name, when, hidden }) => ({ name, when, ...(hidden && { hidden }) }))
    expect(await asked('pro')).toEqual([{ name: 'seats', when: [] }, { name: 'days', when: [], hidden: true }, { name: 'other', when: [], hidden: true }])
    expect(await asked('free')).toEqual([
      { name: 'seats', when: [], hidden: true },
      { name: 'days', when: ["NOT (plan = 'pro') AND @form.trial = \"yes\""] },
      { name: 'other', when: ["NOT (plan = 'pro') AND NOT (@form.trial = \"yes\")"] },
    ])
  })

  it("reads a custom component's fallback, its inputs included, as a client without the component does", async () => {
    const tree = node('Dialog', { title: 'Pick' }, { type: 'SenderPicker', props: {}, children: [], custom: true, fallback: [node('Input', { name: 'to', label: 'To', type: 'email' })] })
    expect((await walkDialog(tree, { record, data: {} }, reader())).inputs.map((input) => input.name)).toEqual(['to'])
  })

  it("reads a property a read's JSON lacks as missing, and waits on a path through a relation", async () => {
    const tree = node(
      'Dialog',
      { title: 'Contact' },
      node('FunctionData', { name: 'contact', function: 'contact', query: {} }, node('Show', { when: 'isNull(person.email)' }, node('Input', { name: 'email', label: 'Email' }))),
      node('Show', { when: "customer.kind = 'business'" }, node('Input', { name: 'vat', label: 'VAT' })),
    )
    const walked = await walkDialog(tree, { record: { customer: 4 }, data: {} }, vi.fn<DialogRead>(async () => ({ ok: true, value: { person: {} } })))
    expect(walked.inputs.map(({ name, when, hidden }) => ({ name, when, ...(hidden && { hidden }) }))).toEqual([{ name: 'email', when: [] }, { name: 'vat', when: ["customer.kind = 'business'"] }])
  })
})

describe('settledDefaults', () => {
  it('holds the defaults written with no slot, of every input, as the form holds them before anything draws', () => {
    expect(settledDefaults(sendInvoice)).toEqual({ cc: 'books@shop.example' })
  })
})
