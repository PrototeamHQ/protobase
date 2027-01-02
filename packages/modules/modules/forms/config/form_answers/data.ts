import { byRole, f, resource, where } from '@protobase/schema'

/** forms.answers: one answer of a submission, written by the database from it, in the field of its question's type, so a list filters by it from an index. Unique: (submission_id, question) */
export const formAnswers = resource('form_answers')
  .table('forms.answers')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    submission_id: f.relation('form_submissions').readOnly().filterable(),
    template_id: f.relation('form_templates').readOnly().filterable(),
    question: f.text().readOnly().filterable(),
    label: f.text().readOnly(),
    answer: f.text().readOnly(),
    position: f.integer().readOnly().sortable(),
    text_value: f.text().readOnly().optional().filterable(),
    choice_value: f.text().readOnly().optional().filterable(),
    number_value: f.decimal({ precision: 20, scale: 6 }).readOnly().optional().filterable(),
    boolean_value: f.boolean().readOnly().optional().filterable(),
    date_value: f.date().readOnly().optional().filterable(),
    file: f.file().readOnly().optional(),
    submitted_at: f.timestamp().readOnly().optional(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.submission_id, 'read')
  // Those of a draft, which has no time it was sent, are read by who reads the draft: its maker alone
  .access({ read: byRole().or(() => where.isNull('submitted_at')), create: () => false, update: () => false, delete: () => false })
