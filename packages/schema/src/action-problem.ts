import type { ResourceModel } from './model'

/** What is wrong with `action` as one a caller may do on a record: neither a write of one nor an action the resource declares. */
export const actionProblem = ({ name, actionCapabilities = {} }: ResourceModel, action: string) => {
  const actions = ['update', 'delete', ...Object.keys(actionCapabilities)]
  return actions.includes(action) ? undefined : `"${action}" is nothing a role can be allowed on ${name}: use one of ${actions.join(', ')}`
}
