import type { ActionReads } from './check-action-paths'
import { treeFindings, type Findings, type PageCheckInput } from './check-page'
import { structureProblems } from './check-structure'
import type { LayoutNode } from './node'
import { pruneTree, type CallerAccess } from './prune-page'
import type { ReadPlan } from './read-plan'

// A record page's block tree (`l.blocks`) is checked and planned as a composed page's, inside the page's own record:
// `@root`, and the bottom of the stack its bare names search. Its key comes from the address, so no read waits for it.

/**
 * What is wrong with a block tree on the record page of `resource`, and the names in it a nearer record shadows; with
 * `focus`, the tree of its focus page (`.record({ focus: true, tree })`), rooted in a `FocusPage`. `own` names the tree's
 * own actions, and `ownReads` says what one of them asks and answers, which goes unchecked without.
 */
export const recordBlocksFindings = (tree: LayoutNode, resource: string, input: PageCheckInput, { focus = false, own = [], ownReads }: { focus?: boolean; own?: readonly string[]; ownReads?: (name: string) => ActionReads } = {}): Findings => {
  const structure = structureProblems(tree, { stack: [], root: resource }, { focus })
  if (structure.length > 0) return { problems: structure, warnings: [] }
  // An own action runs for its `Action` whatever the view calls by that name
  const actionReads = (at: string, name: string) => (at === resource && own.includes(name) ? ownReads?.(name) : input.actionReads?.(at, name))
  return treeFindings(tree, { ...input, root: resource, actions: withOwn(input.actions, resource, own), actionReads })
}

// A tree's own actions (`l.blocks(tree, { actions })`) are the record's there, beside its view's
const withOwn = (actions: (resource: string) => ReadonlySet<string>, resource: string, own: readonly string[]) =>
  own.length === 0 ? actions : (name: string) => (name === resource ? new Set([...actions(name), ...own]) : actions(name))

/** A block tree on the record page of `resource` as one caller may see it, with its read plan, `own` the names of its own actions they get; `undefined` when nothing of it is left. */
export const pruneRecordBlocks = (tree: LayoutNode, resource: string, access: CallerAccess, own: readonly string[] = []): { tree: LayoutNode; reads: ReadPlan } | undefined =>
  pruneTree(tree, { ...access, actions: withOwn(access.actions, resource, own) }, resource)
