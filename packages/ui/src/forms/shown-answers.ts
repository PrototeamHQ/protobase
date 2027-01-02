import { evaluateCondition, fieldPlaces, hiddenEverywhere, isStatePath, parseCondition, scopeValue, type LayoutNode } from '@protobase/layout'
import { inputSource } from '../app/create/hidden-fields'

const isAnswerPath = (path: string) => path.startsWith('@form.') && !isStatePath(path)

/**
 * The answers of the questions of `tree` that show, which a form kept by question sends and its conditions read: one that
 * no longer shows counts for nothing, so a question only has to name the answer it comes after, and hides with the question
 * of that answer. One pass in the order the questions are asked, as each comes after the answers it shows for. A condition
 * on anything else, such as `@form.valid`, hides no answer from the others.
 */
export const shownAnswers = (tree: LayoutNode) => {
  const places = [...fieldPlaces(tree, inputSource)]
  const conditions = new Map(places.flatMap(([, list]) => list.flatMap(({ must, mustNot }) => [...must, ...mustNot])).map((when) => [when, parseCondition(when)]))
  return (values: Readonly<Record<string, unknown>>): Record<string, unknown> => {
    const form = { ...values }
    const holds = (when: string) => {
      const condition = conditions.get(when)!
      if (!condition.ok) return false
      if (!condition.paths.every(isAnswerPath)) return
      return evaluateCondition(condition, Object.fromEntries(condition.paths.map((path) => [path, scopeValue({ stack: [], form }, path)])))
    }
    for (const [name, list] of places) if (hiddenEverywhere(list, holds)) delete form[name]
    return form
  }
}
