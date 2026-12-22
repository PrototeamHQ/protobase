import type { ResourceModel } from '@protobase/schema'
import { disableProblems, isActionDisableList } from './action-disable'
import type { ActionInputWording } from './block-props'
import type { LayoutNode } from './node'
import { actsOnList, type Scope } from './walk'

type ActionBlockCheck = {
  models: Record<string, ResourceModel>
  actions: (resource: string) => ReadonlySet<string>
  actionInputs?: (resource: string, action: string) => ReadonlySet<string>
}

/**
 * What is wrong with an `Action` block's own options on `resource`, the records it runs on: its disable conditions,
 * `all` outside a list, and wording for an input its action does not have.
 */
export const actionBlockProblems = (node: LayoutNode, scope: Scope, resource: string | undefined, { models, actions, actionInputs }: ActionBlockCheck): string[] => {
  const { disable, all, inputs } = node.props as { disable?: unknown; all?: unknown; inputs?: Record<string, ActionInputWording> }
  const name = String(node.props.name)
  const problems: string[] = []
  if (all !== undefined && !actsOnList(node, scope)) problems.push('"all" is for an action that runs on every record of the list around it: put it in a RelatedList or LinkedRecords, outside its RecordRepeater')
  if (resource === undefined) {
    if (disable !== undefined) problems.push('"disable" reads the record the action runs on, which an action of the page has none of')
    return problems
  }
  // A list of the wrong shape is the prop check's to name
  if (isActionDisableList(disable) && models[resource]) problems.push(...disableProblems(disable, { models, resource, actions: actions(resource) }))
  const named = actionInputs?.(resource, name)
  for (const input of typeof inputs === 'object' && inputs !== null ? Object.keys(inputs) : []) {
    if (named && !named.has(input)) problems.push(`inputs: action "${name}" on ${resource} has no input "${input}"`)
  }
  return problems
}
