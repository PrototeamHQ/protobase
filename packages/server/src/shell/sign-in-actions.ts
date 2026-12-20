import { functionChoicesOf, walkTree, type CallerAccess, type DialogModel, type ShellModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { servedNoRecordActions } from '../no-record-actions/served-actions'

// A sign-in notice's button may run one of the shell's own actions, such as a flow whose dialog shows the steps to use
// a template, for someone not signed in: only one whose calls and reads are of public functions, served on the sign-in
// page with the dialogs it opens, as `/meta` would serve them to a caller who may read no resource.

/** The shell's actions the sign-in page's notices name, by name. */
export const signInActionNames = (shell: ShellModel) => new Set((shell.signIn.notices ?? []).flatMap((notice) => (notice.links ?? []).flatMap((link) => (link.action === undefined ? [] : [link.action]))))

// What someone who has not signed in may use: the public functions, and no resource
const signedOut = (publicFunctions: ReadonlySet<string>): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), functions: (name) => publicFunctions.has(name), reader: { roles: [] } })

/** The actions the sign-in page's notices run, as someone not signed in gets them, and the dialogs they open. */
export const signInActions = (shell: ShellModel, dialogs: readonly DialogModel[], publicFunctions: ReadonlySet<string>): { actions: ActionModel[]; dialogs: DialogModel[] } => {
  const named = signInActionNames(shell)
  if (named.size === 0) return { actions: [], dialogs: [] }
  return servedNoRecordActions(shell.actions.filter((action) => named.has(action.name)), signedOut(publicFunctions), dialogs, false)
}

// Every function an action calls, and every one the dialogs it opens read, in their trees and their inputs' choices
const functionsOf = (action: ActionModel, dialogs: readonly DialogModel[]) => {
  const steps = action.run?.kind === 'flow' ? action.run.steps : []
  const opened = new Set(steps.flatMap((step) => ('dialog' in step ? [step.dialog] : [])))
  const read: string[] = steps.flatMap((step) => ('call' in step ? [step.call] : []))
  for (const dialog of dialogs.filter((entry) => opened.has(entry.name) && entry.resource === undefined)) {
    walkTree(dialog.tree, (node) => {
      if (node.custom) return
      if (typeof node.props.function === 'string') read.push(node.props.function)
      const choices = functionChoicesOf(node)
      if (choices) read.push(choices.function)
    })
  }
  return [...new Set(read)]
}

/**
 * What is wrong with the actions the sign-in page's notices name: one the shell does not have, one that calls or reads a
 * function that is not public, or one someone not signed in still cannot run, such as one whose dialog reads a resource.
 */
export const signInActionProblems = (shell: ShellModel, dialogs: readonly DialogModel[], publicFunctions: ReadonlySet<string>): string[] => {
  const served = new Set(signInActions(shell, dialogs, publicFunctions).actions.map((action) => action.name))
  return [...signInActionNames(shell)].flatMap((name) => {
    const action = shell.actions.find((each) => each.name === name)
    if (!action) return [`signIn notice link: action "${name}" is no action of the shell`]
    const closed = functionsOf(action, dialogs).filter((fn) => !publicFunctions.has(fn))
    if (closed.length > 0) return [`signIn notice link: action "${name}" calls or reads ${closed.map((fn) => `"${fn}"`).join(', ')}, which is not public, so nobody signed out can run it: give it public: true`]
    return served.has(name) ? [] : [`signIn notice link: action "${name}" reads what nobody signed out may, such as a resource`]
  })
}
