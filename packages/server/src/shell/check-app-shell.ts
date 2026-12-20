import { treeFindings, type ShellModel } from '@protobase/layout'
import { goTarget } from '@protobase/schema/internal'
import { signInActionProblems } from './sign-in-actions'
import { noRecordActionProblems, noRecordDialogFindings, openedDialogNames, type NoRecordCheck } from '../no-record-actions/action-checks'

// The shell is checked as the server starts: its trees as a page's tree outside a record, its actions as ones that run on
// no record, whose `when` reads the session, which the server decides for each caller, or the shell's function reads,
// which the browser decides, the dialogs its flows open on no record, and the functions its reads, actions and the
// sign-in page's codes call.

type ShellCheck = NoRecordCheck & { publicFunctions: ReadonlySet<string> }

const shellKind = { what: 'a shell action', items: false }

/** The dialogs the shell's flows open, by name. */
export const shellDialogNames = (shell: ShellModel): Set<string> => openedDialogNames(shell.actions)

/** Throws one error listing everything the shell names that the app does not have; returns the trees' warnings. */
export const checkAppShell = (shell: ShellModel, input: ShellCheck): string[] => {
  const problems: string[] = []
  const warnings: string[] = []
  const data = new Set(Object.keys(shell.data))
  for (const [name, read] of Object.entries(shell.data)) {
    if (!input.functions.has(read.function)) problems.push(`data "${name}": reads "${read.function}", which is no API function of the app`)
  }
  const trees = [...shell.topBar.map((tree) => ({ at: 'topBar', tree })), ...(shell.topBarEnd ?? []).map((tree) => ({ at: 'topBarEnd', tree })), ...shell.banner.map((tree) => ({ at: 'banner', tree }))]
  for (const { at, tree } of trees) {
    const found = treeFindings(tree, { ...input, data: [...data] })
    problems.push(...found.problems.map((problem) => `${at}: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `${at}: ${warning}`))
  }
  for (const action of shell.actions) problems.push(...noRecordActionProblems(action, input, data, shellKind).map((problem) => `action "${action.name}": ${problem}`))
  // A dialog of a shell flow opens on no record, so it is checked outside one
  const dialogs = noRecordDialogFindings(shell.actions, input, 'a shell action')
  problems.push(...dialogs.problems)
  warnings.push(...dialogs.warnings)
  for (const redeem of shell.signIn.redeem ?? []) {
    if (!input.functions.has(redeem.function)) problems.push(`signIn.redeem "${redeem.param}": calls "${redeem.function}", which is no API function of the app`)
    else if (!input.publicFunctions.has(redeem.function)) problems.push(`signIn.redeem "${redeem.param}": calls "${redeem.function}", which is not public, so nobody signed out can call it: give it public: true`)
  }
  // The sign-in page reads before anyone signs in, so only a public function answers it
  for (const [name, read] of Object.entries(shell.signIn.data ?? {})) {
    if (!input.functions.has(read.function)) problems.push(`signIn.data "${name}": reads "${read.function}", which is no API function of the app`)
    else if (!input.publicFunctions.has(read.function)) problems.push(`signIn.data "${name}": reads "${read.function}", which is not public, so nobody signed out can read it: give it public: true`)
  }
  problems.push(...signInActionProblems(shell, input.dialogs, input.publicFunctions))
  for (const link of (shell.signIn.notices ?? []).flatMap((notice) => notice.links ?? [])) {
    if (link.href === undefined) continue
    const target = goTarget(link.href)
    if (!target || !('url' in target)) problems.push(`signIn notice link "${link.label}": "${link.href}" is no https: URL, which the sign-in page opens in a new tab`)
  }
  if (problems.length > 0) throw new Error(`The shell does not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}
