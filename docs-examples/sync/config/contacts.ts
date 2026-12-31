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
    name: f.text(),
    email: f.text().optional(),
    language: f.text().optional().readOnly(),
    company_id: f.relation('companies').optional(),
    // Only this app's, which the CRM never sees.
    note: f.text().optional(),
  })
  .primaryKey((r) => r.id)
  .sync(crm, {
    path: 'contacts',
    ...lists,
    map: {
      name: 'name',
      email: 'emails.primary',
      // Only read, as nothing says how to write it.
      language: (row) => row.locale?.slice(0, 2),
      company_id: { from: 'company.id', matchBy: 'external_id', to: (id) => ({ company: { id } }) },
    },
    changedAt: 'updated_at',
    changedBy: ['updated_by'],
    byKeys: (ids) => ({ ids: ids.join(','), limit: ids.length }),
    push: {
      update: ({ key, body }) => ({ method: 'PATCH', path: `contacts/${key}`, body }),
      create: { request: ({ id, body }) => ({ method: 'POST', path: 'contacts', body, headers: { 'idempotency-key': id } }), key: 'data.id' },
      refusal: ({ body }) => ({ reason: body.message, fields: body.errors }),
    },
  })
