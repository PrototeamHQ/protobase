import { pruneTree, readerOnlyHolds, type CallerAccess, type LayoutNode, type PageModel, type ReadPlan, type ShellModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'

// The shell as one caller sees it in `/meta`: its trees pruned as a page's are, a `Show` on the reader decided, and the
// actions whose `when` holds for them and whose calls they may make. A shell action's `when` reads the session alone,
// so the server decides it and the page gets only the actions it draws.

/** A tree of the shell with the reads that draw it. */
export type ShellTree = { tree: LayoutNode; reads: ReadPlan }

/** The shell in a caller's `/meta`: each part only when something of it is left. */
export type CallerShell = { topBar?: ShellTree[]; banner?: ShellTree[]; actions?: ActionModel[] }

const trees = (shell: readonly LayoutNode[], access: CallerAccess) => shell.flatMap((tree) => pruneTree(tree, access) ?? [])

// Whether the caller may run every call of the action; a link calls nothing
const callable = (action: ActionModel, access: CallerAccess) =>
  action.run?.kind !== 'flow' || action.run.steps.every((step) => !('call' in step) || (access.functions?.(step.call) ?? false))

const shown = (action: ActionModel, access: CallerAccess): ActionModel[] => {
  if (action.when !== undefined && readerOnlyHolds(action.when, access.reader) === false) return []
  if (!callable(action, access)) return []
  const { when: _, otherwise: __, reason: ___, ...served } = action
  return [served]
}

/** The shell `access`'s caller sees, or `undefined` when nothing of it is left for them. */
export const callerShell = (shell: ShellModel, access: CallerAccess): CallerShell | undefined => {
  const topBar = trees(shell.topBar, access)
  const banner = trees(shell.banner, access)
  const actions = shell.actions.flatMap((action) => shown(action, access))
  if (topBar.length === 0 && banner.length === 0 && actions.length === 0) return
  return { ...(topBar.length > 0 && { topBar }), ...(banner.length > 0 && { banner }), ...(actions.length > 0 && { actions }) }
}

/** The caller's shell trees as pages, for what reads every tree of a page alike, such as the texts their `<Trans>` name. */
export const shellPages = (shell: CallerShell | undefined): PageModel[] =>
  [...(shell?.topBar ?? []), ...(shell?.banner ?? [])].map(({ tree }, index) => ({ name: `shell-${index}`, title: '', tree }))
