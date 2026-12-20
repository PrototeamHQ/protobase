import { parseCondition, walkTree, type PageModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { addressPlaceholders, parseTemplatePath, stepPaths, templatePlaceholders } from '@protobase/schema/internal'
import { noRecordActionProblems, noRecordDialogFindings, type NoRecordCheck } from './action-checks'

// A composed page's own actions, which its `<Action name>`s place where no record is around: on the page itself, or
// on an item, such as a row of an API function's answer, whose keys `{{id}}` and `when` read.

const pageKind = { what: 'a page action', items: true }

const conditionPaths = (when: string | undefined) => {
  if (when === undefined) return []
  const parsed = parseCondition(when)
  return parsed.ok ? parsed.paths : []
}

/** Whether the action reads the item it is placed in: a slot of a step or its link, or a name of its `when`, of no `@` variable. */
export const readsItem = (action: ActionModel) => {
  const { run } = action
  const slots = run?.kind === 'flow' ? run.steps.flatMap(stepPaths) : run?.kind === 'link' ? ('to' in run ? addressPlaceholders(run.to) : templatePlaceholders(run.href)) : []
  return slots.some((slot) => parseTemplatePath(slot)?.kind === 'context') || conditionPaths(action.when).some((path) => !path.startsWith('@'))
}

// Each placement of one of the page's actions: in no record, and in an item when the action reads one
const placementProblems = (page: PageModel, actions: ReadonlyMap<string, ActionModel>) => {
  const problems: string[] = []
  walkTree(page.tree, (node, { path, scope }) => {
    if (node.custom || node.type !== 'Action' || node.props.resource !== undefined) return
    const action = actions.get(String(node.props.name))
    if (!action) return
    const around = scope.stack.at(-1)
    if (scope.stack.some((frame) => frame.resource !== undefined)) problems.push(`${path}: "${action.name}" is the page's own action, which runs on no record, but it sits in one; name "resource" for the record's, or move it out`)
    else if (readsItem(action) && !around?.item) problems.push(`${path}: "${action.name}" reads the item it is placed in, but sits in none: put it in a row of a function read's answer`)
  })
  return problems
}

/** Throws one error listing what each page's own actions name that the app does not have, or where they cannot run. */
export const checkPageActions = (pages: readonly PageModel[], input: NoRecordCheck) => {
  const problems: string[] = []
  for (const page of pages) {
    const actions = page.actions ?? []
    if (actions.length === 0) continue
    const at = `Page "${page.name}"`
    for (const action of actions) problems.push(...noRecordActionProblems(action, input, new Set(), pageKind).map((problem) => `${at}: action "${action.name}": ${problem}`))
    problems.push(...placementProblems(page, new Map(actions.map((action) => [action.name, action]))).map((problem) => `${at}: ${problem}`))
    problems.push(...noRecordDialogFindings(actions, input, `${at}'s actions`, true).problems)
  }
  if (problems.length > 0) throw new Error(`The pages' own actions do not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
