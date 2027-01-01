import { extendResource, l } from '@protobase/schema'

/** A confirmed order's button that makes its invoice, and the invoices made from it. */
export const orderInvoicesIn = ({ currency }: { currency?: string }) => extendResource('orders', {
  actions: (a) => [
    a.create('create_invoice', {
      label: 'Create invoice',
      icon: 'file-text',
      when: `status != 'draft' AND status != 'cancelled'${currency === undefined ? '' : ` AND currency_code = '${currency}'`}`,
      resource: 'invoices',
      inputs: (i) => [i.date('issued_at', { label: 'Issue date' }), i.date('due_at', { label: 'Due date' })],
      values: { order_id: '{{id}}', company_id: '{{company_id}}', issued_at: '{{@form.issued_at}}', due_at: '{{@form.due_at}}', ...(currency === undefined && { currency_code: '{{currency_code}}' }) },
      open: true,
    }),
  ],
  layout: () => [l.related('Invoices', { resource: 'invoices', field: 'order_id', columns: ['number', 'status', 'issued_at', 'due_at', 'total'] })],
})
