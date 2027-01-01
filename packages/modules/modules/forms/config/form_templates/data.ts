import { f, FieldIssue, resource } from '@protobase/schema'
import { slugOf } from '../../form/names'

/** forms.templates: a kind of form the business defines, such as a CO reading, which every submission of it is found by. Unique: (slug) */
export const formTemplates = resource('form_templates')
  .table('forms.templates')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    name: f.text().max(200).filterable().sortable(),
    slug: f.text().max(80).regex(/^([a-z0-9][a-z0-9_-]*)?$/, 'Use lowercase letters, digits, - and _').default('').filterable(),
    thanks: f.text().max(2000).default('Thank you. Your answers were sent.'),
    access: f.enum(['signed_in', 'public']).default('signed_in'),
    archived: f.boolean().default(false).filterable(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .search((r) => [r.name])
  .tenant((r) => r.organization_id)
  .history()
  .prepare((values, { operation }) => {
    if (operation !== 'create' || values.slug) return values
    const slug = slugOf(values.name!)
    if (slug === '') throw new FieldIssue('slug', 'Give the form an address of letters and digits')
    return { ...values, slug }
  })
