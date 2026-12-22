import type { ViewModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'
import { noRecordActionProblems, noRecordDialogFindings, type NoRecordCheck } from './action-checks'

// A record page's block tree may have actions of its own (`l.blocks(tree, { actions })`), which its `<Action name>`s
// place on the record or on a row of a function read's answer, off the record's rail. They are checked as a composed
// page's own: links and flows of dialogs on no record, calls and a go step, their slots reading the row or the record.

const blockKind = { what: 'a block action', items: true }

/** Throws one error listing what each block tree's own actions name that the app does not have. */
export const checkBlockActions = (views: readonly ViewModel[], input: NoRecordCheck) => {
  const problems: string[] = []
  for (const view of views) {
    for (const item of layoutItems(view.layout)) {
      if (item.kind !== 'blocks' || !item.actions) continue
      const at = `View "${view.resource}" blocks`
      // `{{@root.<field>}}` reads the record page's own record
      const root = input.models[view.resource]
      const kind = { ...blockKind, ...(root && { root }) }
      for (const action of item.actions) problems.push(...noRecordActionProblems(action, input, new Set(), kind).map((problem) => `${at}: action "${action.name}": ${problem}`))
      problems.push(...noRecordDialogFindings(item.actions, input, `${at}' actions`, true).problems)
    }
  }
  if (problems.length > 0) throw new Error(`The record pages' block actions do not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
