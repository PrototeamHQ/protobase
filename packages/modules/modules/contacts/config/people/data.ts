import { f, resource } from '@protobase/schema'

/** crm.people */
export const people = resource('people')
  .table('crm.people')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    company_id: f.relation('companies').filterable().sortable(),
    first_name: f.text(),
    last_name: f.text(),
    email: f.text().optional(),
    phone: f.text().optional(),
    job_title: f.text().optional(),
    // The account this person signs in with, by which a role reads the records of their companies. See "Records related to the person" in the access reference.
    user_id: f.text().optional().filterable(),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
