import { Banner, Box, Link, Row, Show, Text, type LayoutNode } from '@protobase/layout'
import { FieldIssue, printFilter, where } from '@protobase/schema'
import type { Guidance, Question } from './question'
import { answersTo } from './shown-when'
import { nameOf } from './stored-file'

/** Guidance as its author wrote it, its limits and answers as text. */
export type WrittenGuidance = {
  above: string | null
  below: string | null
  answers: string | null
  message: string
  document: string | null
  document_label: string | null
  phone: string | null
  phone_label: string | null
}

// A limit without the zeros Postgres fills its fraction with. It stays text, as a JavaScript number holds no 20 digits
const plain = (limit: string) => (limit.includes('.') ? limit.replace(/\.?0+$/, '') : limit)

/** The guidance of `question` as it is published. Throws what is wrong with it. */
export const guidanceOf = (question: Pick<Question, 'label' | 'type' | 'choices'>, written: WrittenGuidance): Guidance => {
  const refuse = (problem: string) => new FieldIssue('template_id', `The guidance of "${question.label}" shows ${problem}`)
  const { above, below, answers, message, document, document_label, phone, phone_label } = written
  if ((above !== null || below !== null) && question.type !== 'number') throw refuse('above or below a number, and the question does not take one')
  return {
    ...(above !== null && { above: plain(above) }),
    ...(below !== null && { below: plain(below) }),
    ...(answers !== null && { answers: answersTo(question, answers, (problem) => refuse(`for some answers, ${problem}`)) }),
    message,
    ...(document !== null && { document: { file: document, label: document_label || nameOf(document).replace(/\.pdf$/i, '') } }),
    ...(phone !== null && { call: { phone, label: phone_label || phone } }),
  }
}

// A button in a box of its own: links beside each other would else run on as one line of text, without a gap
const button = (to: { href: string; newTab?: boolean }, label: string) => Box({ children: Link({ ...to, variant: 'secondary', className: 'max-sm:min-h-11', children: label }) })

const conditionOf = (key: string, { above, below, answers = [] }: Guidance) => {
  const answer = `@form.${key}`
  const is = where.eq as (path: string, value: string | boolean) => ReturnType<typeof where.and>
  // A limit is written as its digits, which are compared one by one, not as the number they make
  return [...(above !== undefined ? [`${answer} > ${above}`] : []), ...(below !== undefined ? [`${answer} < ${below}`] : []), ...answers.map((value) => printFilter(is(answer, value)))].join(' OR ')
}

/** What shows under the question at `key` for the answers its guidance is for; `urls` link its PDFs, by the file they are stored as. */
export const guidanceNodes = (key: string, guidance: readonly Guidance[], urls: ReadonlyMap<string, string>): LayoutNode[] =>
  guidance.map((each) => {
    const pdf = each.document && urls.get(each.document.file)
    const buttons = [
      ...(pdf !== undefined ? [button({ href: pdf, newTab: true }, each.document!.label)] : []),
      ...(each.call ? [button({ href: `tel:${each.call.phone.replace(/[^+\d]/g, '')}` }, each.call.label)] : []),
    ]
    return Show({
      when: conditionOf(key, each),
      children: Banner({
        tone: 'warning',
        children: [Text({ className: 'whitespace-pre-line', children: each.message }), ...(buttons.length > 0 ? [Row({ className: 'mt-2 flex-wrap gap-2', children: buttons })] : [])],
      }),
    })
  })
