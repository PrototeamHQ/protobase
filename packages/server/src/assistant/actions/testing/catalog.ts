import type { DialogModel, LayoutChild, LayoutNode, LayoutValue } from '@protobase/layout'
import type { ActionModel, ResourceModel, ViewModel } from '@protobase/schema'
import { vi } from 'vitest'
import type { ApprovalAnswer } from '../../approval'
import type { ToolRecords } from '../../records'
import type { ToolContext } from '../../tools'
import type { ActionCatalog, FunctionAnswer, FunctionRequest, ToolActions } from '../tool-actions'

// An app with invoices and the actions on them, for the action tools' tests.

const node = (type: string, props: Record<string, LayoutValue> = {}, ...children: LayoutChild[]): LayoutNode => ({ type, props, children })

export const invoices = {
  name: 'invoices',
  primaryKey: ['id'],
  fields: {
    id: { name: 'id', type: 'integer', readOnly: true },
    number: { name: 'number', type: 'text', readOnly: false },
    status: { name: 'status', type: 'text', readOnly: false },
    summary: { name: 'summary', type: 'text', readOnly: false },
  },
} as unknown as ResourceModel

export const actionsOfInvoices: ActionModel[] = [
  { name: 'pay', label: 'Mark paid', bulk: false, when: "status = 'open'", inputs: [{ name: 'note', kind: 'text', label: 'Note', required: true }], run: { kind: 'update', values: { status: 'paid', summary: '{{note}}' } } },
  { name: 'remove', label: 'Delete', bulk: false, variant: 'danger', confirm: 'Delete this invoice?', run: { kind: 'delete' } },
  { name: 'summarize', label: 'Summarize', bulk: false, run: { kind: 'ai', writes: 'summary' } },
  { name: 'send', label: 'Send', bulk: false, when: "status = 'draft'", run: { kind: 'flow', steps: [{ dialog: 'send_invoice' }, { call: 'send-invoice', body: { id: '{{id}}', to: '{{@form.to}}', number: '{{@data.preview.number}}' } }] } },
  { name: 'open_site', label: 'Open', bulk: false, run: { kind: 'link', href: 'https://pay.example/{{number}}' } },
  { name: 'print', label: 'Print', bulk: false },
]

export const sendInvoice: DialogModel = {
  name: 'send_invoice',
  resource: 'invoices',
  tree: node('Dialog', { title: 'Send invoice {{number}}' }, node('FunctionData', { name: 'preview', function: 'send-preview', query: { id: '{{id}}' } }, node('Input', { name: 'to', label: 'To', type: 'email', required: true, defaultValue: '{{email}}' }))),
}

export const catalog: ActionCatalog = {
  models: [invoices],
  views: [{ resource: 'invoices', names: { singular: 'Invoice', plural: 'Invoices' }, fields: {}, layout: [], actions: actionsOfInvoices } as unknown as ViewModel],
  permissions: { invoices: { update: true, delete: true } },
  dialogs: [sendInvoice],
}

/** A context whose invoice 7 is a draft, whose functions answer `answers` by name, and whose user approves. */
export const actionContext = (answers: Record<string, FunctionAnswer> = {}, record: Record<string, unknown> = { id: 7, number: 'F-7', status: 'draft' }) => {
  const call = vi.fn(async (name: string, _request: FunctionRequest): Promise<FunctionAnswer> => answers[name] ?? { ok: true, value: null })
  const actions: ToolActions = { catalog: async () => catalog, call, generate: vi.fn(async () => ({ record: { ...record, summary: 'Short' }, etag: '"v2"' })) }
  const records = {
    get: vi.fn(async () => ({ record, etag: '"v1"' })),
    update: vi.fn(async () => ({ record, etag: '"v2"' })),
    delete: vi.fn(async () => ({ record, etag: '"v1"' })),
  }
  const context = {
    session: { user: { id: 1, roles: ['sales'] } },
    locale: 'en' as const,
    show: () => {},
    approve: vi.fn(async (): Promise<ApprovalAnswer> => 'approved'),
    records: records as unknown as ToolRecords,
    resources: async () => ({ models: catalog.models, views: catalog.views }),
    actions,
  } satisfies ToolContext
  return { context, call, records, actions }
}
