import { f, resource } from '@protobase/schema'

/** forms.answers: one answer of a submission, in the field of its question's type, so a list of submissions filters by it from an index. */
export const formAnswers = resource('form_answers')
  .table('forms.answers')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    submission_id: f.relation('form_submissions').filterable(),
    template_id: f.relation('form_templates').filterable(),
    question: f.text().filterable(),
    position: f.integer(),
    text_value: f.text().optional().filterable(),
    choice_value: f.text().optional().filterable(),
    number_value: f.decimal({ precision: 20, scale: 6 }).optional().filterable(),
    boolean_value: f.boolean().optional().filterable(),
    date_value: f.date().optional().filterable(),
    file: f.file().capture().optional(),
    caption: f.text().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.submission_id, 'read')
  .access({ create: () => false, update: () => false })
