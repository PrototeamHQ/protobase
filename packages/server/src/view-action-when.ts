import { bareFieldProblem, parseCondition } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { actionConditionError } from '@protobase/schema/internal'

/** The fields an action's `when` reads, or none when it has none or does not parse, which startup refuses. */
export const actionWhenFields = (when: string | undefined) => {
  if (when === undefined) return []
  const parsed = parseCondition(when)
  return parsed.ok ? parsed.paths : []
}

/**
 * An action's `when` parses and reads only fields the record has: a list decides it for every row from the row alone,
 * so it follows no relation and counts no records. A view written as data is checked as the builder checks its options.
 */
export const actionWhenErrors = (view: ViewModel, model: ResourceModel) =>
  view.actions.flatMap((action) => {
    const option = actionConditionError(action) ?? (action.confirmWhen !== undefined && action.confirm === undefined ? '"confirmWhen" needs the "confirm" it asks' : undefined)
    if (option) return [`action "${action.name}": ${option}`]
    return [...conditionErrors(action.name, 'when', action.when, model), ...conditionErrors(action.name, 'confirmWhen', action.confirmWhen, model)]
  })

// What is wrong with one of an action's conditions, `when` or `confirmWhen`, named `option`
const conditionErrors = (action: string, option: string, condition: string | undefined, model: ResourceModel) => {
  if (condition === undefined) return []
  const parsed = parseCondition(condition)
  if (!parsed.ok) return [`action "${action}": "${option}" is not a valid condition: ${parsed.message}`]
  return parsed.paths.flatMap((path) => {
    if (!Object.hasOwn(model.fields, path)) return [`action "${action}": "${option}" names "${path}", but an action's condition reads only fields ${model.name} has`]
    const bare = parsed.bare.includes(path) ? bareFieldProblem(path, model.fields[path]) : undefined
    return bare ? [`action "${action}": ${bare}`] : []
  })
}
