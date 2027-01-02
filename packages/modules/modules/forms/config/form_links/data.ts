import { f, resource } from '@protobase/schema'

/**
 * forms.links: a record a filled-in form is about, written by the database from the submission, which the record's page
 * lists its forms by. Who may read these learns which records forms are about, also those they may not read. Unique: (submission_id, resource, record_key)
 */
export const formLinks = resource('form_links')
  .table('forms.links')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    submission_id: f.relation('form_submissions').readOnly().filterable(),
    template_id: f.relation('form_templates').readOnly().filterable(),
    resource: f.text().readOnly().filterable(),
    record_key: f.text().readOnly().filterable(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.submission_id, 'read')
  .access({ create: () => false, update: () => false, delete: () => false })
