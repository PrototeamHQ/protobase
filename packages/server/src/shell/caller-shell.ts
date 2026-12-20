import { pruneTree, type CallerAccess, type DialogModel, type LayoutNode, type PageModel, type ReadPlan, type ShellModel, type ShellRead } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { servedNoRecordActions } from '../no-record-actions/served-actions'

// The shell as one caller sees it in `/meta`: its trees pruned as a page's are, a `Show` on the reader decided, its
// function reads they may make, the dialogs its flows open on no record, and the actions whose calls they may make. An
// action's `when` that reads the session alone is decided here, so the page gets only the actions it draws; one that
// reads the shell's function reads, an answer of the moment, goes to the page, which decides it as it reads them.

/** A tree of the shell with the reads that draw it. */
export type ShellTree = { tree: LayoutNode; reads: ReadPlan }

/** The shell in a caller's `/meta`: each part only when something of it is left. */
export type CallerShell = { topBar?: ShellTree[]; topBarEnd?: ShellTree[]; banner?: ShellTree[]; actions?: ActionModel[]; data?: Record<string, ShellRead> }

/** The shell in a caller's `/meta`, and the dialogs its flows open, which `/meta` serves with the others. */
export type CallerShellParts = { shell: CallerShell | undefined; dialogs: DialogModel[] }

const trees = (shell: readonly LayoutNode[], access: CallerAccess, data: readonly string[]) => shell.flatMap((tree) => pruneTree(tree, access, undefined, data) ?? [])

/**
 * The shell `access`'s caller sees, or `undefined` when nothing of it is left for them, with the dialogs its flows open
 * on no record, of `dialogs`, as they may see them. A function read they may not call is left out, and a condition or
 * slot that reads it reads nothing.
 */
export const callerShell = (shell: ShellModel, access: CallerAccess, dialogs: readonly DialogModel[] = []): CallerShellParts => {
  const data = Object.fromEntries(Object.entries(shell.data).filter(([, read]) => access.functions?.(read.function) ?? false))
  // A tree that reads a read the caller does not get is pruned as one that reads a field they cannot see
  const names = Object.keys(data)
  const { actions, dialogs: opened } = servedNoRecordActions(shell.actions, access, dialogs, false)
  // A tree places only the actions the caller gets, as a page's tree does its own
  const placing = { ...access, pageActions: new Set(actions.map((action) => action.name)) }
  const topBar = trees(shell.topBar, placing, names)
  const topBarEnd = trees(shell.topBarEnd ?? [], placing, names)
  const banner = trees(shell.banner, placing, names)
  if (topBar.length === 0 && topBarEnd.length === 0 && banner.length === 0 && actions.length === 0) return { shell: undefined, dialogs: [] }
  return {
    shell: { ...(topBar.length > 0 && { topBar }), ...(topBarEnd.length > 0 && { topBarEnd }), ...(banner.length > 0 && { banner }), ...(actions.length > 0 && { actions }), ...(Object.keys(data).length > 0 && { data }) },
    dialogs: opened,
  }
}

/** The caller's shell trees as pages, for what reads every tree of a page alike, such as the texts their `<Trans>` name. */
export const shellPages = (shell: CallerShell | undefined): PageModel[] =>
  [...(shell?.topBar ?? []), ...(shell?.topBarEnd ?? []), ...(shell?.banner ?? [])].map(({ tree }, index) => ({ name: `shell-${index}`, title: '', tree }))
