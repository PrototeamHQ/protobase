/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Field, Link, Page, Show } from './blocks'
import { checkDialogs, dialogFindings, pruneDialog } from './check-dialog'
import { Dialog, dialog } from './dialog'
import { Text } from './elements'
import { Errors, FunctionData, Input, Segmented, Select } from './form-inputs'
import { page } from './page'
import { scopeValue } from './scope-values'
import type { LayoutChildren } from './node'
import { Trans } from './translations'
import { models, restricted } from './testing/models'

const input = { models, actions: () => new Set<string>(), functions: new Set(['send-preview']) }

// The invoices app's Send dialog, as its flow opens it on an invoice
const send = dialog(
  'send_invoice',
  <Dialog title="Send invoice" description="Send it from your own mailbox?">
    <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}', kind: 'send', signature: '{{@form.signature}}', from: '{{@form.from}}' }}>
      <Select name="from" label="From" choices="{{senders}}" value="{{from}}" emptyText="Your mailbox’s own address" />
      <Show when="from_refused = true">
        <Text className="text-sm text-danger-text">
          <Trans i18nKey="send.from_refused" values={{ from: '{{from}}' }} />
        </Text>
      </Show>
      <Show when="sender_signature = true">
        <Segmented name="signature" label="Signature" choices={[{ id: 'sender', name: 'Own' }, { id: 'generic', name: 'Generic' }]} defaultValue="sender" />
      </Show>
      <Input name="to" type="email" label="To" defaultValue="{{to}}" />
      <Errors />
      <Field source="subject" label="Subject" />
      <Field source="number" label="Number" />
      <Field source="message" label="Message" emptyText="No message" />
      <Text>Invoice {'{{../number}}'}, now {'{{@data.preview.number}}'} from {'{{@form.from}}'}</Text>
    </FunctionData>
  </Dialog>,
).toModel()

describe('dialog()', () => {
  it('keeps a secret of several lines as it keeps one of one line', () => {
    const lines = (children: LayoutChildren, defaultValue?: string) => () => dialog('set_env', <Dialog title="Set the env"><Input name="env" type="secret-multiline" label="Variables" {...(defaultValue !== undefined && { defaultValue })} />{children}</Dialog>)
    expect(lines(<Text>Typed, kept from view.</Text>)).not.toThrow()
    expect(lines(<Text>{'You typed {{@form.env}}'}</Text>)).toThrow('@form.env reads the secret input "env", whose value only the calls of the dialog\'s button get')
    expect(lines(<Text>Typed</Text>, 'A=1')).toThrow('the secret input "env" takes no defaultValue')
  })

  it('refuses a secret input with a default, or whose value the dialog shows or reads', () => {
    const secret = (children: LayoutChildren) => () => dialog('set_key', <Dialog title="Set the key"><Input name="value" type="secret" label="Value" />{children}</Dialog>)
    expect(secret(<Text>Typed, kept from view.</Text>)).not.toThrow()
    expect(secret(<Text>{'You typed {{@form.value}}'}</Text>)).toThrow('@form.value reads the secret input "value", whose value only the calls of the dialog\'s button get')
    expect(secret(<Show when="@form.value = 'x'"><Text>Same</Text></Show>)).toThrow('@form.value reads the secret input "value"')
    expect(secret(<FunctionData name="check" function="check-key" query={{ key: '{{@form.value}}' }} />)).toThrow('@form.value reads the secret input "value"')
    expect(() => dialog('set_key', <Dialog title="Set the key"><Input name="value" type="secret" label="Value" defaultValue="abc" /></Dialog>)).toThrow('the secret input "value" takes no defaultValue')
  })

  it('keeps the tree as data', () => {
    expect(send.name).toBe('send_invoice')
    expect(send.tree.type).toBe('Dialog')
  })

  it('refuses a root that is no Dialog, a name not taken, inputs and reads named twice, and its blocks outside a dialog', () => {
    expect(() => dialog('Send', <Dialog title="x" />)).toThrow('Dialog name "Send" must start with a lowercase letter')
    expect(() => dialog('x', <Page title="x" />)).toThrow('the root element is <Page>, it must be <Dialog>')
    expect(() => dialog('x', <Dialog title="x"><Input name="a" label="A" /><Input name="a" label="B" /></Dialog>)).toThrow('two inputs are named "a" where both can show; @form.a reads one')
    // One in each branch of a Show asks for one answer, as only one draws
    expect(() => dialog('x', <Dialog title="x"><Input name="kind" label="Kind" /><Show when="@form.kind = 'a'" fallback={<Input name="model" label="Other model" />}><Input name="model" label="Model" /></Show></Dialog>)).not.toThrow()
    expect(() => dialog('x', <Dialog title="x"><Select name="a" label="A" choices="{{a}} or {{b}}" /></Dialog>)).toThrow('"choices" must be a list of choices')
    expect(() => page('p', <Page title="x"><Input name="a" label="A" /></Page>)).toThrow("<Input> sits only in a dialog or a page's <Form>: write it in a dialog('<name>', <Dialog>...</Dialog>) or a <Form>")
  })
})

describe('dialog checks', () => {
  it('reads the answer by bare names, the record through ../ and @root, @form and @data anywhere', () => {
    expect(dialogFindings(send, 'invoices', input)).toEqual({ problems: [], warnings: [] })
  })

  it('names an unknown function, input, read and field', () => {
    const tree = (
      <Dialog title="x">
        <FunctionData name="preview" function="send-previw" query={{ id: '{{idd}}', from: '{{@form.form}}', n: '{{@data.preveiw.number}}' }} />
        <Input name="from" label="From" />
      </Dialog>
    )
    expect(dialogFindings(dialog('x', tree).toModel(), 'invoices', input).problems).toEqual([
      '<Dialog> › <FunctionData name="preview">: query: "idd" is no field of invoices (@root); did you mean id?',
      '<Dialog> › <FunctionData name="preview">: query: "@form.form": no input of the form is named "form"; did you mean from?',
      '<Dialog> › <FunctionData name="preview">: query: "@data.preveiw.number": no <FunctionData> or input of the form is named "preveiw"; did you mean preview?',
      '<Dialog> › <FunctionData name="preview">: no function "send-previw"; add functions/send-previw.ts',
    ])
  })

  it('checks each dialog on every resource whose flows open it, and finds one named twice', () => {
    expect(checkDialogs([send], new Map([['send_invoice', ['invoices']]]), input)).toEqual([])
    expect(() => checkDialogs([send], new Map([['send_invoice', ['plans']]]), input)).toThrow('Dialog "send_invoice" on plans: <Dialog> › <FunctionData name="preview"> › <Text>: text "{{../number}}": "../number": "number" is no field of plans (@root)')
    expect(() => checkDialogs([send, send], new Map(), input)).toThrow('Dialog "send_invoice" is defined twice')
  })

  it('plans its function reads beside its record reads', () => {
    const pruned = pruneDialog(send, 'invoices', { models, permissions: {}, actions: () => new Set(), functions: () => true })
    expect(pruned?.resource).toBe('invoices')
    expect(pruned?.reads).toEqual({ reads: [], functions: [{ block: '/children/0', name: 'preview', function: 'send-preview', query: { id: '{{id}}', kind: 'send', signature: '{{@form.signature}}', from: '{{@form.from}}' } }], outside: [] })
  })

  it('leaves out a function read the caller may not call, with what draws its answer', () => {
    const pruned = pruneDialog(send, 'invoices', { models: restricted({}), permissions: {}, actions: () => new Set(), functions: () => false })
    expect(pruned?.tree.children).toEqual([])
    expect(pruned?.reads?.functions).toBeUndefined()
  })

  it('withholds the dialog when what is left reads a function read that was left out', () => {
    const choices = dialog(
      'choose_sender',
      <Dialog title="Send">
        <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}' }}>
          <Text>{'{{subject}}'}</Text>
        </FunctionData>
        <Segmented name="from" label="From" choices="{{@data.preview.senders}}" required />
      </Dialog>,
    ).toModel()
    expect(pruneDialog(choices, 'invoices', { models, permissions: {}, actions: () => new Set(), functions: () => true })?.name).toBe('choose_sender')
    expect(pruneDialog(choices, 'invoices', { models, permissions: {}, actions: () => new Set(), functions: () => false })).toBeUndefined()
  })

  it('refuses an input default that reads itself through @form, and takes one that reads another input', () => {
    const reply = (subject: string) =>
      dialog(
        'reply',
        <Dialog title="Reply">
          <Input name="topic" label="Topic" defaultValue="Invoice" />
          <Input name="subject" label="Subject" defaultValue={subject} />
          <Input name="other" label="Other" defaultValue="{{@form.subject}}" />
        </Dialog>,
      ).toModel()
    expect(dialogFindings(reply('Re: {{@form.topic}}'), 'invoices', input).problems).toEqual([])
    expect(dialogFindings(reply('Re: {{@form.subject}}'), 'invoices', input).problems).toEqual(['<Dialog>: the defaultValue of input "subject" reads itself through @form (subject → subject)'])
    expect(dialogFindings(reply('{{@form.other}}'), 'invoices', input).problems).toEqual([
      '<Dialog>: the defaultValue of input "subject" reads itself through @form (subject → other → subject)',
      '<Dialog>: the defaultValue of input "other" reads itself through @form (other → subject → other)',
    ])
  })

  it('keeps a link to a custom create page whose values are no fields of the resource, and leaves it out without one', () => {
    const credit = dialog(
      'credit',
      <Dialog title="Credit">
        <Link to={{ kind: 'create', resource: 'invoices', values: { credits: '{{id}}' } }}>Credit note</Link>
      </Dialog>,
    ).toModel()
    const access = { models, permissions: {}, actions: () => new Set<string>(), functions: () => true }
    expect(pruneDialog(credit, 'invoices', { ...access, createPages: new Set(['invoices']) })?.name).toBe('credit')
    expect(pruneDialog(credit, 'invoices', access)?.tree.children).toEqual([])
  })
})

describe('@form and @data values', () => {
  it('reads the inputs and the function reads of the dialog around a path', () => {
    const scope = { stack: [], form: { from: 'me@example.com' }, data: { preview: { number: '2026-001' } } }
    expect(scopeValue(scope, '@form.from')).toBe('me@example.com')
    expect(scopeValue(scope, '@data.preview.number')).toBe('2026-001')
    expect(scopeValue(scope, '@data.preview')).toEqual({ number: '2026-001' })
    expect(scopeValue(scope, '@form.to')).toBeUndefined()
    expect(scopeValue({ stack: [] }, '@form.from')).toBeUndefined()
  })
})

describe("a dialog's own button and when it stays open", () => {
  const lock = (props: Partial<Parameters<typeof Dialog>[0]>) => dialog('lock', Dialog({ title: 'Lock', ...props, children: Input({ name: 'note', label: 'Note' }) })).toModel()
  const problems = (props: Partial<Parameters<typeof Dialog>[0]>) => dialogFindings(lock(props), 'invoices', { models, actions: () => new Set() }).problems.join('\n')

  it('read the record, the form and what the calls answered, each name checked', () => {
    expect(problems({ button: "status = 'open'", stays: '@data.lock.key:* AND @form.note:*' })).toBe('')
    expect(problems({ button: 'nope > 0' })).toContain('button: "nope" is no field of invoices')
    expect(problems({ stays: 'nope:*' })).toContain('stays: "nope" is no field of invoices')
    expect(problems({ submit: [{ text: 'Lock {{nope}}' }] })).toContain('submit 1: "nope" is no field of invoices')
  })

  it('leave the dialog out for a caller who cannot read what they name', () => {
    const access = { models: restricted({ invoices: ['total', 'memo'] }), permissions: {}, actions: () => new Set<string>() }
    for (const props of [{ button: 'total > 0' }, { stays: 'memo:*' }]) expect(pruneDialog(lock(props), 'invoices', access)).toBeUndefined()
    expect(pruneDialog(lock({ button: "status = 'open'" }), 'invoices', access)).toBeDefined()
  })
})
