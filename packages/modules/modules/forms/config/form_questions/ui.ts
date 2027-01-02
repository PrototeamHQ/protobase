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
    shown_if_id: r.shown_if_id.label('Only after').help('A choice or a yes or no above it. Left empty, it always shows. A section hides its questions too.')
      .choices({ filter: 'template_id = {{@form.template_id}} AND (type = "choice" OR type = "yes_no")', orderBy: 'position' }),
    shown_answers: r.shown_answers.label('With the answer').help('One per line; any of them shows it. For yes or no: Yes or No.').multiline(),
  }))
  .list((r) => ({ columns: [r.position, r.label, r.type, r.required, r.choices, r.help, r.shown_if_id, r.shown_answers] }))
