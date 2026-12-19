import { callableButtons, flowStepProblems, pruneDialog, pruneTree, readerOnlyHolds, type CallerAccess, type DialogModel, type LayoutNode, type PageModel, type ReadPlan, type ShellModel, type ShellRead } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'

// The shell as one caller sees it in `/meta`: its trees pruned as a page's are, a `Show` on the reader decided, its
// function reads they may make, the dialogs its flows open on no record, and the actions whose calls they may make. An
// action's `when` that reads the session alone is decided here, so the page gets only the actions it draws; one that
// reads the shell's function reads, an answer of the moment, goes to the page, which decides it as it reads them.

/** A tree of the shell with the reads that draw it. */
export type ShellTree = { tree: LayoutNode; reads: ReadPlan }

/** The shell in a caller's `/meta`: each part only when something of it is left. */
export type CallerShell = { topBar?: ShellTree[]; banner?: ShellTree[]; actions?: ActionModel[]; data?: Record<string, ShellRead> }

/** The shell in a caller's `/meta`, and the dialogs its flows open, which `/meta` serves with the others. */
export type CallerShellParts = { shell: CallerShell | undefined; dialogs: DialogModel[] }

const trees = (shell: readonly LayoutNode[], access: CallerAccess, data: readonly string[]) => shell.flatMap((tree) => pruneTree(tree, access, undefined, data) ?? [])

// Whether the caller may run every call of the action, and gets every dialog it opens; a link calls nothing
const runnable = (action: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[]) =>
  action.run?.kind !== 'flow' || flowStepProblems(action.run.steps, undefined, dialogs, (name) => access.functions?.(name) ?? false).length === 0

// The action with only the buttons of its dialogs the caller may use
const withButtons = (action: ActionModel, access: CallerAccess): ActionModel =>
  action.run?.kind === 'flow' ? { ...action, run: { ...action.run, steps: callableButtons(action.run.steps, (name) => access.functions?.(name) ?? false) } } : action

const shown = (declared: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[]): ActionModel[] => {
  const action = withButtons(declared, access)
  const decided = action.when === undefined ? true : readerOnlyHolds(action.when, access.reader)
  if (decided === false || !runnable(action, access, dialogs)) return []
  if (decided === undefined) return [action]
  const { when: _, otherwise: __, reason: ___, ...served } = action
  return [served]
}

// The dialogs the shell's flows open, as the caller may see them on no record
const openedDialogs = (shell: ShellModel, dialogs: readonly DialogModel[], access: CallerAccess) => {
  const opened = new Set(shell.actions.flatMap(({ run }) => (run?.kind === 'flow' ? run.steps.flatMap((step) => ('dialog' in step ? [step.dialog] : [])) : [])))
  return dialogs.filter((dialog) => opened.has(dialog.name)).flatMap((dialog) => pruneDialog(dialog, undefined, access) ?? [])
}

/**
 * The shell `access`'s caller sees, or `undefined` when nothing of it is left for them, with the dialogs its flows open
 * on no record, of `dialogs`, as they may see them. A function read they may not call is left out, and a condition or
 * slot that reads it reads nothing.
 */
export const callerShell = (shell: ShellModel, access: CallerAccess, dialogs: readonly DialogModel[] = []): CallerShellParts => {
  const data = Object.fromEntries(Object.entries(shell.data).filter(([, read]) => access.functions?.(read.function) ?? false))
  // A tree that reads a read the caller does not get is pruned as one that reads a field they cannot see
  const names = Object.keys(data)
  const topBar = trees(shell.topBar, access, names)
  const banner = trees(shell.banner, access, names)
  const served = openedDialogs(shell, dialogs, access)
  const actions = shell.actions.flatMap((action) => shown(action, access, served))
  const kept = new Set(actions.flatMap(({ run }) => (run?.kind === 'flow' ? run.steps.flatMap((step) => ('dialog' in step ? [step.dialog] : [])) : [])))
  const opened = served.filter((dialog) => kept.has(dialog.name))
  if (topBar.length === 0 && banner.length === 0 && actions.length === 0) return { shell: undefined, dialogs: [] }
  return {
    shell: { ...(topBar.length > 0 && { topBar }), ...(banner.length > 0 && { banner }), ...(actions.length > 0 && { actions }), ...(Object.keys(data).length > 0 && { data }) },
    dialogs: opened,
  }
}

/** The caller's shell trees as pages, for what reads every tree of a page alike, such as the texts their `<Trans>` name. */
export const shellPages = (shell: CallerShell | undefined): PageModel[] =>
  [...(shell?.topBar ?? []), ...(shell?.banner ?? [])].map(({ tree }, index) => ({ name: `shell-${index}`, title: '', tree }))
