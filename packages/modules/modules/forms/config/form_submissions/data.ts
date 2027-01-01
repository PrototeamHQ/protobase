import { f, resource } from '@protobase/schema'

/** forms.submissions: a form somebody filled in. Every form of one kind is this resource filtered by its template. The form itself writes them, never the resource. */
export const formSubmissions = resource('form_submissions')
  .table('forms.submissions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').filterable(),
    version_id: f.relation('form_versions').filterable(),
    status: f.enum(['draft', 'submitted']).filterable(),
    submitted_by: f.text().readOnly().optional().filterable(),
    submitted_at: f.timestamp().readOnly().optional().filterable().sortable(),
    search_text: f.text().readOnly(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.search_text])
  .tenant((r) => r.organization_id)
  .access({ create: () => false, update: () => false })
  .history()
