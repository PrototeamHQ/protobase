import { f, resource } from '@protobase/schema'

/** forms.templates: a kind of form the business defines, such as a CO reading, which every submission of it is found by. */
export const formTemplates = resource('form_templates')
  .table('forms.templates')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    slug: f.text().filterable(),
    name: f.text().filterable().sortable(),
    description: f.text().optional(),
    access: f.enum(['signed_in', 'public']).default('signed_in'),
    archived: f.boolean().default(false).filterable(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.name])
  .tenant((r) => r.organization_id)
  .history()
