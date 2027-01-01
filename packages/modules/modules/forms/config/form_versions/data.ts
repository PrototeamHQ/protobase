import { f, resource } from '@protobase/schema'

/** forms.versions: what a template asks. A published version never changes, as its submissions are read by it. */
export const formVersions = resource('form_versions')
  .table('forms.versions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').filterable(),
    number: f.integer().readOnly(),
    status: f.enum(['draft', 'published', 'retired']).readOnly(),
    questions: f.json(),
    layout: f.json().optional(),
    published_at: f.timestamp().readOnly().optional(),
    published_by: f.text().readOnly().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.template_id, 'read')
