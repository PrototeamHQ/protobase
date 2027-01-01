import { FieldInput, Section, Show, type LayoutNode } from '@protobase/layout'
import { Fragment } from '@protobase/layout/jsx-runtime'
import type { Question } from './question'
import { conditionsOf, conditionText } from './shown-when'

/** The questions as the form's page lays them out: under the heading of their section, each only while it is to be answered. */
export const formLayout = (questions: readonly Question[]): LayoutNode => {
  const conditions = conditionsOf(questions)
  const shown = ({ key }: Question, node: LayoutNode) => {
    const when = conditionText(conditions.get(key)!.own)
    return when === undefined ? node : Show({ when, children: node })
  }
  const inputs = (asked: readonly Question[]) => asked.map((question) => shown(question, FieldInput({ source: question.key })))
  const starts = questions.flatMap(({ type }, index) => (type === 'section' ? [index] : []))
  const sections = starts.map((start, index) => {
    const heading = questions[start]!
    return shown(heading, Section({ title: heading.label, ...(heading.help && { help: heading.help }), columns: 1, children: inputs(questions.slice(start + 1, starts[index + 1])) }))
  })
  return Fragment({ children: [...inputs(questions.slice(0, starts[0])), ...sections] })
}
