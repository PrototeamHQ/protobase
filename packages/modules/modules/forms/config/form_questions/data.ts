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
    type: f.enum(questionTypes).default('text'),
    required: f.boolean().default(false),
    choices: f.text().max(5000).optional(),
    help: f.text().max(2000).optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.template_id, 'read')
  .position((r) => r.position, { within: (r) => r.template_id })
  .validate(({ type, choices }) => {
    const message = choicesProblem(type, choices)
    return message === undefined ? undefined : [{ field: 'choices', message }]
  })
  // A question without choices has none, rather than an empty text
  .prepare((values) => (values.choices?.trim() === '' ? { ...values, choices: null } : values))
  .prepare(keepQuestionKey)
