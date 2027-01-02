import { l, view } from '@protobase/schema'
import type { formGuidance } from './data'

export const formGuidanceView = view<typeof formGuidance>('form_guidance')
  .nav({ hidden: true })
  .title((r) => r.message)
  .names({ singular: 'Guidance', plural: 'Guidance' })
  .fields((r) => ({
    template_id: r.template_id.label('Form'),
    question_id: r.question_id.label('Question').help('A number, a choice or a yes or no.')
      .choices({ filter: 'template_id = {{@form.template_id}} AND (type = "number" OR type = "choice" OR type = "yes_no")', orderBy: 'position' }),
    above: r.above.help('For a number: shows once the answer is higher than this.'),
    below: r.below.help('For a number: shows once the answer is lower than this.'),
    answers: r.answers.label('With the answer').help('For a choice or a yes or no: one per line, any of them shows it. For yes or no: Yes or No.').multiline(),
    message: r.message.label('What to do').help('Such as: measure again, and call your supervisor if it stays this high.').multiline(),
    document: r.document.label('PDF').help('Opens with a button beside the text.'),
    document_label: r.document_label.label('Text on the PDF button').help("Left empty, the PDF's name."),
    phone: r.phone.label('Phone number').help('Who can help, such as the number of the people on call. A button calls it.').format('phone'),
    phone_label: r.phone_label.label('Text on the call button').help('Left empty, the phone number.'),
  }))
  .list((r) => ({ columns: [r.question_id, r.above, r.below, r.answers, r.message] }))
  .layout((r) => [
    l.section('When it shows', [r.template_id, r.question_id, r.above, r.below, r.answers]),
    l.section('What it says', [r.message, r.document, r.document_label, r.phone, r.phone_label]),
  ])
