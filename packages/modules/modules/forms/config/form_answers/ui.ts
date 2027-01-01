import { view } from '@protobase/schema'
import type { formAnswers } from './data'

export const formAnswersView = view<typeof formAnswers>('form_answers')
  .nav({ hidden: true })
  .title((r) => r.label)
  .names({ singular: 'Answer', plural: 'Answers' })
  .fields((r) => ({
    submission_id: r.submission_id.label('Filled-in form'),
    template_id: r.template_id.label('Form'),
    label: r.label.label('Question'),
    question: r.question.label('Question key'),
  }))
  .list((r) => ({ columns: [r.template_id, r.label, r.answer, r.submitted_at] }))
