/** @jsxImportSource @protobase/layout */
import { ApiError, type InvokeOptions } from '@protobase/client'
import { Dialog, Errors, Field, FunctionData, Input, Segmented, Select, Show, Text, Trans, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel, FlowStep, ResourceModel } from '@protobase/schema'

// A send dialog for the stories and tests: Send and Send again of an invoice, as an app without a UI plugin writes them.
// Its preview answers what would go out, from the address chosen, and the send refuses a From address the sender may
// not use and a To address that is none.

const signatureChoices = [
  { id: 'sender', name: 'The address’s own' },
  { id: 'generic', name: 'Generic' },
]

const sendTree = (kind: 'send' | 'again') => (
  <Dialog title={kind === 'send' ? 'Send invoice' : 'Send again'} description="Send the invoice from your own mailbox, with its PDF attached?">
    <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}', kind, signature: '{{@form.signature}}', from: '{{@form.from}}' }}>
      <Select name="from" label="From" choices="{{senders}}" value="{{from}}" emptyText="Your mailbox’s own address" />
      <Show when="from_refused = true">
        <Text className="text-sm text-danger-text">
          <Trans i18nKey="send.from_refused" values={{ from: '{{from}}' }} />
        </Text>
      </Show>
      <Show when="sender_signature = true">
        <Segmented name="signature" label="Signature" help="The From address has a signature of its own." choices={signatureChoices} defaultValue="sender" />
      </Show>
      {kind === 'again' ? <Input name="to" type="email" label="To" help="Type another address to send a copy there instead." defaultValue="{{to}}" /> : <Field source="to" label="To" />}
      <Errors />
      <Field source="subject" label="Subject" />
      <Field source="number" label="Number" />
      <Field source="message" label="Message" emptyText="No message" />
    </FunctionData>
  </Dialog>
)

/** The dialogs as `/meta` serves them on invoices, each with its read plan. */
export const sendDialogs = (models: Record<string, ResourceModel>): DialogModel[] =>
  (['send', 'again'] as const).map((kind) => {
    const tree = dialog(kind === 'send' ? 'send_invoice' : 'send_again', sendTree(kind)).toModel().tree
    return { name: kind === 'send' ? 'send_invoice' : 'send_again', resource: 'invoices', tree, reads: compileReadPlan(tree, { models, root: 'invoices' }).plan }
  })

/** The steps of Send and Send again. */
export const sendSteps = (kind: 'send' | 'again'): FlowStep[] => [
  { dialog: kind === 'send' ? 'send_invoice' : 'send_again' },
  { call: 'send-invoice', body: { id: '{{id}}', kind, ...(kind === 'send' && { number: '{{@data.preview.number}}' }), from: '{{@data.preview.from}}', signature: '{{@form.signature}}', ...(kind === 'again' && { to: '{{@form.to}}' }) } },
]

/** Send and Send again, as `a.flow` builds them. */
export const sendActions: ActionModel[] = [
  { name: 'send_invoice', label: 'Send', icon: 'send', bulk: false, run: { kind: 'flow', steps: sendSteps('send') } },
  { name: 'send_again', label: 'Send again', icon: 'copy', bulk: false, run: { kind: 'flow', steps: sendSteps('again') } },
]

/** The app's texts the dialog names. */
export const sendTexts = { locale: 'en', messages: { 'send.from_refused': 'You may not send from {from}: add it to the Mailbox section of your account page, or choose another' } }

const problem = (status: number, slug: string, detail: string, errors?: unknown[]) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: 'Refused', status, detail, ...(errors && { errors: errors as never }) })

const senders = ['', 'billing@veldhuis.example', 'sam@veldhuis.example']

/**
 * The app's functions as they answer: the preview of what goes out, read with `from` left out until one is chosen, and the
 * send, which refuses an address the sender may not use and a To that is no address. `sent` hears each send's body.
 */
export const sendFunctions = (sent: (body: unknown) => void) => async (name: string, { query, body }: InvokeOptions = {}) => {
  if (name === 'send-preview') {
    const from = query?.from ?? 'old@veldhuis.example'
    const refused = !senders.includes(from)
    const signed = from === 'sam@veldhuis.example' && query?.signature !== 'generic'
    return {
      number: 'INV-1107',
      from,
      from_refused: refused,
      senders,
      sender_signature: from === 'sam@veldhuis.example',
      to: 'info@brandtlogistik.example',
      subject: 'Invoice INV-1107',
      message: signed ? 'Please find the invoice attached.\n\nSam Veldhuis' : '',
    }
  }
  const sending = body as { from?: string; to?: string }
  if (sending.from !== undefined && !senders.includes(sending.from)) throw problem(403, 'from-refused', `You may not send from ${sending.from}`)
  if (sending.to !== undefined && !sending.to.endsWith('.example')) throw problem(400, 'invalid-recipient', 'Give one email address to send to', [{ field: 'to', code: 'invalid-recipient', message: 'Send to an address of a client' }])
  sent(body)
  return { sent: true }
}
