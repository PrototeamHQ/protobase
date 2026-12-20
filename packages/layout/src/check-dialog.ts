import { treeFindings, type Findings, type PageCheckInput } from './check-page'
import { defaultCycleProblems } from './check-input-defaults'
import type { DialogModel } from './dialog'
import { pruneTree, type CallerAccess } from './prune-page'

// A dialog is checked and served inside the record of each resource whose flows open it, as a record page's blocks
// are inside the page's record: its `{{id}}` is that record's.

/**
 * Everything a dialog names that the models do not have, inside the record of `resource`, which its flow runs on, or
 * on no record without one, as the shell's flows open it, reading what the calls before it answered as `@data` (`data`),
 * and an input default that reads itself.
 */
export const dialogFindings = (dialog: DialogModel, resource: string | undefined, input: PageCheckInput, data: readonly string[] = [], item = false): Findings => {
  const found = treeFindings(dialog.tree, { ...input, ...(resource !== undefined && { root: resource }), ...(data.length > 0 && { data }), ...(item && { item }) })
  return { ...found, problems: [...found.problems, ...defaultCycleProblems(dialog.tree).map((problem) => `<Dialog>: ${problem}`)] }
}

/**
 * Throws one error listing every problem of every dialog, each checked inside the record of every resource whose
 * flows open it (`openers`); returns the warnings of shadowed names, which `strict` makes problems.
 */
export const checkDialogs = (dialogs: readonly DialogModel[], openers: ReadonlyMap<string, readonly string[]>, input: PageCheckInput): string[] => {
  const problems: string[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  for (const dialog of dialogs) {
    if (seen.has(dialog.name)) problems.push(`Dialog "${dialog.name}" is defined twice`)
    seen.add(dialog.name)
    for (const resource of openers.get(dialog.name) ?? []) {
      const found = dialogFindings(dialog, resource, input)
      for (const problem of found.problems) problems.push(`Dialog "${dialog.name}" on ${resource}: ${problem}`)
      for (const warning of found.warnings) (input.strict ? problems : warnings).push(`Dialog "${dialog.name}" on ${resource}: ${warning}`)
    }
  }
  if (problems.length > 0) throw new Error(`The dialogs do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}

/**
 * The dialog as one caller may see it on a record of `resource`, or on no record without one, with the read plan of
 * what is left: what names a resource, field or function they cannot use is left out, as on a page. `undefined` when
 * nothing is left, or when what is left reads an input or function read that was left out, such as a choice list from
 * a preview they may not call.
 */
export const pruneDialog = (dialog: DialogModel, resource: string | undefined, access: CallerAccess, data: readonly string[] = [], item = false): DialogModel | undefined => {
  const pruned = pruneTree(dialog.tree, access, resource, data.length > 0 ? data : undefined, item)
  if (!pruned || dialogFindings({ ...dialog, tree: pruned.tree }, resource, { models: access.models, actions: access.actions, ...(access.createPages && { createPages: access.createPages }), ...(access.anyLinks && { anyLinks: true }) }, data, item).problems.length > 0) return
  return { name: dialog.name, ...(resource !== undefined && { resource }), ...pruned }
}
