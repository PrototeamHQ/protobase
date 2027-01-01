import { view } from '@protobase/schema'
import { questionTypeLabels } from '../../form/question'
import type { formQuestions } from './data'

export const formQuestionsView = view<typeof formQuestions>('form_questions')
  .nav({ hidden: true })
  .title((r) => r.label)
  .names({ singular: 'Question', plural: 'Questions' })
  .fields((r) => ({
    template_id: r.template_id.label('Form'),
    label: r.label.label('Question'),
    type: r.type.label('Answer').valueLabels(questionTypeLabels),
    choices: r.choices.help('For a choice, one per line.').multiline(),
    help: r.help.label('Explanation').help('Shown with the question.'),
  }))
  .list((r) => ({ columns: [r.position, r.label, r.type, r.required, r.choices, r.help] }))
