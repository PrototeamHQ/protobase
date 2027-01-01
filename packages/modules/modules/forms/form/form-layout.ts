import { FieldInput, Section, Show, type LayoutNode } from '@protobase/layout'
import { Fragment } from '@protobase/layout/jsx-runtime'
import { guidanceNodes } from './guidance'
import type { Question } from './question'
import { conditionsOf, conditionText } from './shown-when'

/**
 * The questions as the form's page lays them out: under the heading of their section, each only while it is to be
 * answered, with the guidance for its answer under it. `urls` link the PDFs of the guidance, by the file they are stored as.
 */
export const formLayout = (questions: readonly Question[], urls: ReadonlyMap<string, string> = new Map()): LayoutNode => {
  const conditions = conditionsOf(questions)
  const shown = ({ key }: Question, nodes: LayoutNode[]) => {
    const when = conditionText(conditions.get(key)!.own)
    return when === undefined ? nodes : [Show({ when, children: nodes })]
  }
  const inputs = (asked: readonly Question[]) =>
    asked.flatMap((question) => shown(question, [FieldInput({ source: question.key }), ...guidanceNodes(question.key, question.guidance ?? [], urls)]))
  const starts = questions.flatMap(({ type }, index) => (type === 'section' ? [index] : []))
  const sections = starts.flatMap((start, index) => {
    const heading = questions[start]!
    return shown(heading, [Section({ title: heading.label, ...(heading.help && { help: heading.help }), columns: 1, children: inputs(questions.slice(start + 1, starts[index + 1])) })])
  })
  return Fragment({ children: [...inputs(questions.slice(0, starts[0])), ...sections] })
}
