import type { LayoutChild, LayoutNode, LayoutValue } from '@protobase/layout'
import { describe, expect, it, vi } from 'vitest'
import { walkDialog, type DialogRead } from './dialog-walk'

const node = (type: string, props: Record<string, LayoutValue> = {}, ...children: LayoutChild[]): LayoutNode => ({ type, props, children })
const trans = (i18nKey: string, values?: Record<string, LayoutValue>) => node('Trans', { i18nKey, ...(values && { values }) })
const texts = { locale: 'nl', messages: { 'send.title': 'Factuur {number} versturen', 'send.from': 'Van' } }

// A send dialog: a preview that reads the record only, and a check that reads the chosen sender
const sendInvoice = node(
  'Dialog',
  { title: trans('send.title', { number: '{{number}}' }), description: 'To {{customer}}' },
  node('FunctionData', { name: 'preview', function: 'send-preview', query: { id: '{{id}}' } }, node('Select', { name: 'from', label: trans('send.from'), choices: '{{senders}}', value: '{{from}}', required: true }), 'Subject: {{subject}}'),
  node('FunctionData', { name: 'check', function: 'sender-check', query: { from: '{{@form.from}}' } }, node('Input', { name: 'note', label: 'Note for {{name}}', defaultValue: 'Re: {{@data.preview.subject}}' })),
  node('Show', { when: "kind = 'b2b'" }, node('Input', { name: 'vat', label: 'VAT number', required: true })),
  node('Input', { name: 'cc', label: 'Copy to', type: 'email' }),
)

const answers: Record<string, unknown> = {
  'send-preview': { senders: [{ id: 'ann@shop.example', name: 'Ann' }, 'sales@shop.example'], from: 'sales@shop.example', subject: 'Invoice F-7' },
  'sender-check': { name: 'Ann' },
}
const reader = () => vi.fn<DialogRead>(async (fn) => ({ ok: true, value: answers[fn] }))
const record = { id: 7, number: 'F-7', customer: 'ACME' }

describe('walkDialog', () => {
  it("fills what the record and the reads that need no answer give, in the reader's language, and keeps the other slots", async () => {
    const read = reader()
    const walked = await walkDialog(sendInvoice, { record, data: {} }, read, texts)

    expect(read).toHaveBeenCalledExactlyOnceWith('send-preview', { id: '7' })
    expect(walked.tree.props).toMatchObject({ title: 'Factuur F-7 versturen', description: 'To ACME' })
    expect(walked.tree.children[0]).toMatchObject({ children: [{ type: 'Select' }, 'Subject: Invoice F-7'] })
    expect(walked.inputs).toEqual([
      { name: 'from', block: 'Select', type: 'text', label: 'Van', required: true, choices: [{ id: 'ann@shop.example', name: 'Ann' }, { id: 'sales@shop.example', name: 'sales@shop.example' }], shows: 'sales@shop.example', when: [] },
      { name: 'note', block: 'Input', type: 'text', label: 'Note for {{name}}', required: false, default: 'Re: Invoice F-7', when: [] },
      { name: 'vat', block: 'Input', type: 'text', label: 'VAT number', required: true, when: ["kind = 'b2b'"] },
      { name: 'cc', block: 'Input', type: 'email', label: 'Copy to', required: false, when: [] },
    ])
    expect(walked.data).toEqual({ preview: answers['send-preview'] })
  })

  it('with the answers, makes every read with them, and an unanswered input holds its default', async () => {
    const read = reader()
    const form: Record<string, unknown> = { from: 'ann@shop.example' }
    const walked = await walkDialog(sendInvoice, { record, form, data: {} }, read)

    expect(read).toHaveBeenLastCalledWith('sender-check', { from: 'ann@shop.example' })
    expect(walked.inputs[1]).toMatchObject({ label: 'Note for Ann' })
    expect(form).toEqual({ from: 'ann@shop.example', note: 'Re: Invoice F-7' })
  })

  it('names a read that answers with a problem, and keeps the slots of what it holds', async () => {
    const read = vi.fn<DialogRead>(async () => ({ ok: false, slug: 'not-found', message: 'No invoice', errors: [] }))
    const walked = await walkDialog(sendInvoice, { record, data: {} }, read)
    expect(walked.failed).toEqual([{ read: 'preview', answer: { ok: false, slug: 'not-found', message: 'No invoice', errors: [] } }])
    expect(walked.inputs[0]).not.toHaveProperty('choices')
  })
})
