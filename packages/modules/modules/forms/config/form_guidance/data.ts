import { f, resource } from '@protobase/schema'

// Exact, where a number would round one of 20 digits
const millionths = (limit: unknown) => {
  const [whole, fraction = ''] = String(limit).split('.')
  return BigInt(whole + fraction.padEnd(6, '0'))
}

const limit = () => f.decimal({ precision: 20, scale: 6 }).optional()

/** forms.guidance: what a template will tell whoever fills it in, for some answers to one of its questions, once it is published again. */
export const formGuidance = resource('form_guidance')
  .table('forms.guidance')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').filterable(),
    question_id: f.relation('form_questions').filterable(),
    above: limit(),
    below: limit(),
    answers: f.text().max(5000).optional(),
    message: f.text().max(2000),
    document: f.file().accept(['application/pdf']).optional(),
    document_label: f.text().max(100).optional(),
    phone: f.text().max(40)
      // Three digits at least, whatever stands between them
      .regex(/^\+?([0-9][ ().-]*){3,}$/, 'Give a phone number, such as +31 20 123 4567').optional(),
    phone_label: f.text().max(100).optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.template_id, 'read')
  .parent((r) => r.question_id, 'read')
  .validate(({ above, below, answers }) => {
    const limits = [above, below].filter((value) => value !== undefined && value !== null)
    if (limits.length === 0 && !answers?.trim()) return [{ field: 'above', message: 'Say when it shows: above or below a number, or with some answers' }]
    if (limits.length === 2 && millionths(below) > millionths(above)) return [{ field: 'below', message: 'Every number is above the one or below the other, so it would always show' }]
  })
  // Without answers it has none, rather than an empty text
  .prepare((values) => ({ ...values, ...(values.answers?.trim() === '' && { answers: null }) }))
