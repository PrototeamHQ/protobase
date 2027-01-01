import { extendResource, l } from '@protobase/schema'

/** An accepted quote's button that makes its order, and the orders made from it. */
export const quoteOrdersIn = ({ currency }: { currency?: string }) => extendResource('quotes', {
  actions: (a) => [
    a.create('create_order', {
      label: 'Create order',
      icon: 'plus',
      when: `status = 'accepted' AND (option_count = 0 OR chosen_option_id:*)${currency === undefined ? '' : ` AND currency_code = '${currency}'`}`,
      resource: 'orders',
      values: { quote_id: '{{id}}', company_id: '{{company_id}}', person_id: '{{person_id}}', notes: '{{notes}}', ...(currency === undefined && { currency_code: '{{currency_code}}' }) },
      open: true,
    }),
  ],
  layout: () => [l.related('Orders', { resource: 'orders', field: 'quote_id', columns: ['number', 'status', 'created_at', 'total'] })],
})
