import { l, view } from '@protobase/schema'
import type { companies } from './data'

export const companiesView = view<typeof companies>('companies')
  .title((r) => r.name)
  .names({ singular: 'Company', plural: 'Companies' })
  .icon('building')
  .fields((r) => ({
    name: r.name.help('The registered name, as it appears on official documents.'),
    status: r.status.help('A lead does no business with you yet, a dormant company no longer does.').format('badge')
      .valueLabels({ lead: 'Lead', active: 'Active', dormant: 'Dormant' })
      .valueColors({ lead: 'blue', active: 'green' }),
    country_code: r.country_code.label('Country'),
    vat_number: r.vat_number.label('VAT number').help('With the country code, such as NL.').format('code'),
    created_at: r.created_at.label('Created').format('absolute'),
  }))
  .list((r) => ({
    columns: [r.name, r.city, r.country_code, r.status, r.email, r.phone, r.created_at],
    search: [r.name],
  }))
  .filters((r, w) => [w.facets(r.status), w.facets(r.country_code)])
  .layout((r) => [
    l.section('Company', [r.name, r.status, r.city, r.country_code, r.vat_number], { help: 'The legal details of the company.' }),
    l.section('Contact', [r.email, r.phone], { help: 'General contact details. People at the company are listed below.' }),
    l.related('People', { resource: 'people', field: 'company_id', columns: ['first_name', 'last_name', 'email', 'phone', 'job_title'] }),
  ])
