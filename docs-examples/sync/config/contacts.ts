import { f, resource } from '@protobase/schema'
import { crm, lists } from './crm'

export const companies = resource('companies')
  .table('companies')
  .fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), name: f.text().readOnly() })
  .primaryKey((r) => r.id)
  .sync(crm, { path: 'companies', ...lists, map: { name: 'name' } })

export const contacts = resource('contacts')
  .table('contacts')
  .fields({
    id: f.integer().readOnly(),
    external_id: f.text().optional().readOnly(),
    name: f.text().readOnly(),
    email: f.text().optional().readOnly(),
    company_id: f.relation('companies').optional().readOnly(),
    // Only this app's, which the CRM never sees.
    note: f.text().optional(),
  })
  .primaryKey((r) => r.id)
  .sync(crm, {
    path: 'contacts',
    ...lists,
    map: {
      name: (row) => `${row.first_name} ${row.last_name}`,
      email: 'emails.primary',
      company_id: { from: 'company.id', matchBy: 'external_id' },
    },
  })
