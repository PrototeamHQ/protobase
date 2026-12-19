import { view } from '@protobase/schema'
import type { arrears } from './data'

export const arrearsView = view<typeof arrears>('arrears')
  .names({ singular: 'Arrears', plural: 'Arrears' })
  .help('Leases with rent outstanding: every charge minus its payments.')
  .fields((r) => ({
    lease_id: r.lease_id.label('Lease'),
    open_charges: r.open_charges.label('Open months').help('Charges not yet paid in full.'),
    balance: r.balance.label('Outstanding').prefix('€').currency('EUR').decimals(2),
    oldest_due_on: r.oldest_due_on.label('Oldest due'),
  }))
  .list((r) => ({ columns: [r.lease_id, r.balance, r.open_charges, r.oldest_due_on], sort: [[r.balance, 'desc']] }))
  .filters((r, w) => [w.range(r.balance, { histogram: true }), w.range(r.open_charges)])
  .actions((a) => [
    // A mail to the lease's primary tenant about what is outstanding, written further in the mail app
    a.link('remind', {
      label: 'Send reminder',
      icon: 'mail',
      href: 'mailto:{{tenant_email}}?subject=Rent%20outstanding%20on%20lease%20{{lease_number}}&body=%E2%82%AC{{balance}}%20is%20outstanding%2C%20the%20oldest%20since%20{{oldest_due_on}}.',
    }),
  ])
