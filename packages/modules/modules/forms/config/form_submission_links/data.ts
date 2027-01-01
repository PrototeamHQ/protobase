import { f, resource } from '@protobase/schema'

/** forms.submission_links: a record a submission is about, such as the job it was filled in on and the boiler it measured. */
export const formSubmissionLinks = resource('form_submission_links')
  .table('forms.submission_links')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    submission_id: f.relation('form_submissions').filterable(),
    template_id: f.relation('form_templates').filterable(),
    resource: f.text().filterable(),
    record_key: f.text().filterable(),
    created_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.submission_id, 'read')
  .access({ create: () => false, update: () => false })
