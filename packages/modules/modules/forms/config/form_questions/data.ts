import { f, resource } from '@protobase/schema'
import { choicesProblem } from '../../form/choices'
import { questionTypes } from '../../form/question'
import { keepQuestionKey } from './question-key'

/** forms.questions: what a template will ask once it is published again. Unique: (template_id, position) and (template_id, key) */
export const formQuestions = resource('form_questions')
  .table('forms.questions')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').filterable().sortable(),
    position: f.integer().sortable(),
    key: f.text().readOnly(),
    label: f.text().max(500),
    type: f.enum(questionTypes).default('text').filterable(),
    required: f.boolean().default(false),
    choices: f.text().max(5000).optional(),
    help: f.text().max(2000).optional(),
    shown_if_id: f.relation('form_questions').optional(),
    shown_answers: f.text().max(5000).optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.template_id, 'read')
  .position((r) => r.position, { within: (r) => r.template_id })
  .validate(({ type, choices, required, shown_if_id, shown_answers }) => {
    const message = choicesProblem(type, choices)
    if (message !== undefined) return [{ field: 'choices', message }]
    if (type === 'section' && required) return [{ field: 'required', message: 'A section heading takes no answer' }]
    const answers = Boolean(shown_answers?.trim())
    if (Boolean(shown_if_id) === answers) return
    return answers ? [{ field: 'shown_if_id', message: 'Say which question these are answers to' }] : [{ field: 'shown_answers', message: 'Give the answers it shows for, one per line' }]
  })
  // A question without choices, or that always shows, has none, rather than an empty text
  .prepare((values) => ({ ...values, ...(values.choices?.trim() === '' && { choices: null }), ...(values.shown_answers?.trim() === '' && { shown_answers: null }) }))
  .prepare(keepQuestionKey)
