import { dialogFindings, flowStepProblems, isReaderPath, parseCondition, treeFindings, type DialogModel, type PageCheckInput, type ShellModel } from '@protobase/layout'
import type { ActionModel, FlowStep } from '@protobase/schema'
import { addressErrors, addressPlaceholders, goTarget, templatePlaceholders } from '@protobase/schema/internal'

// The shell is checked as the server starts: its trees as a page's tree outside a record, its actions as ones that run on
// no record, whose `when` reads the session, which the server decides for each caller, or the shell's function reads,
// which the browser decides, the dialogs its flows open on no record, and the functions its reads, actions and the
// sign-in page's codes call.

type ShellCheck = PageCheckInput & { pages: ReadonlySet<string>; functions: ReadonlySet<string>; publicFunctions: ReadonlySet<string>; dialogs: readonly DialogModel[] }

// Whether a condition's path reads one of the shell's function reads, `@data.<name>.<key>`
const readsShellData = (path: string, data: ReadonlySet<string>) => {
  const [prefix, name, ...keys] = path.split('.')
  return prefix === '@data' && name !== undefined && data.has(name) && keys.length > 0
}

// A condition on what the session says, `@user.*` and `@session.*`, or on what the shell's reads answered, `@data.*`
const whenProblems = (when: string | undefined, data: ReadonlySet<string>) => {
  if (when === undefined) return []
  const parsed = parseCondition(when)
  if (!parsed.ok) return [`"when" is not a valid condition: ${parsed.message}`]
  const other = parsed.paths.filter((path) => !isReaderPath(path) && !readsShellData(path, data))
  if (other.length > 0 || /\bnow\s*\(/.test(when) || when.includes('{{')) return [`"when" names ${other.length > 0 ? other.map((path) => `"${path}"`).join(', ') : 'the time or a slot'}, but a shell action is on no record: its condition reads only @user.*, @session.* and the shell's reads as @data.<name>.<key>`]
  return []
}

// A flow runs on no record: its dialogs' slots, and its calls' and go step's, read only its dialogs' inputs and reads and what its calls before them answered
const flowProblems = (steps: readonly FlowStep[], input: ShellCheck) => {
  const problems = flowStepProblems(steps, undefined, input.dialogs, (name) => input.functions.has(name))
  steps.forEach((step, index) => {
    if ('go' in step && typeof step.go === 'object') problems.push(...addressErrors(step.go, { models: input.models, pages: input.pages, ...(input.createPages && { createPages: input.createPages }), placeholderError: () => undefined }).map((error) => `step ${index + 1}: go: ${error}`))
  })
  return problems
}

/** The dialogs the shell's flows open, by name. */
export const shellDialogNames = (shell: ShellModel): Set<string> =>
  new Set(shell.actions.flatMap(({ run }) => (run?.kind === 'flow' ? run.steps.flatMap((step) => ('dialog' in step ? [step.dialog] : [])) : [])))

const actionProblems = (action: ActionModel, input: ShellCheck, data: ReadonlySet<string>): string[] => {
  const { run } = action
  const own = whenProblems(action.when, data)
  if (action.inputs || action.confirm) own.push('a shell action asks nothing first: it has no inputs and no confirm')
  if (action.otherwise === 'disable') own.push('a shell action whose "when" fails is left out for that caller, so it is never shown disabled: drop "otherwise" and "reason"')
  if (run?.kind === 'link') {
    const slots = 'to' in run ? addressPlaceholders(run.to) : templatePlaceholders(run.href)
    if (slots.length > 0) own.push(`its link fills ${slots.map((slot) => `{{${slot}}}`).join(', ')}, but a shell action is on no record`)
    if ('to' in run) own.push(...addressErrors(run.to, { models: input.models, pages: input.pages, ...(input.createPages && { createPages: input.createPages }), placeholderError: () => undefined }))
    return own
  }
  if (run?.kind === 'flow') return [...own, ...flowProblems(run.steps, input)]
  return [...own, 'a shell action is a link or a flow (a.link, a.flow)']
}

/** Throws one error listing everything the shell names that the app does not have; returns the trees' warnings. */
export const checkAppShell = (shell: ShellModel, input: ShellCheck): string[] => {
  const problems: string[] = []
  const warnings: string[] = []
  const data = new Set(Object.keys(shell.data))
  for (const [name, read] of Object.entries(shell.data)) {
    if (!input.functions.has(read.function)) problems.push(`data "${name}": reads "${read.function}", which is no API function of the app`)
  }
  const trees = [...shell.topBar.map((tree) => ({ at: 'topBar', tree })), ...shell.banner.map((tree) => ({ at: 'banner', tree }))]
  for (const { at, tree } of trees) {
    const found = treeFindings(tree, { ...input, data: [...data] })
    problems.push(...found.problems.map((problem) => `${at}: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `${at}: ${warning}`))
  }
  for (const action of shell.actions) problems.push(...actionProblems(action, input, data).map((problem) => `action "${action.name}": ${problem}`))
  // A dialog of a shell flow opens on no record, so it is checked outside one
  for (const dialog of input.dialogs.filter((entry) => shellDialogNames(shell).has(entry.name))) {
    const found = dialogFindings(dialog, undefined, input)
    problems.push(...found.problems.map((problem) => `dialog "${dialog.name}" of a shell action: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `dialog "${dialog.name}" of a shell action: ${warning}`))
  }
  for (const redeem of shell.signIn.redeem ?? []) {
    if (!input.functions.has(redeem.function)) problems.push(`signIn.redeem "${redeem.param}": calls "${redeem.function}", which is no API function of the app`)
    else if (!input.publicFunctions.has(redeem.function)) problems.push(`signIn.redeem "${redeem.param}": calls "${redeem.function}", which is not public, so nobody signed out can call it: give it public: true`)
  }
  for (const link of (shell.signIn.notices ?? []).flatMap((notice) => notice.links ?? [])) {
    const target = goTarget(link.href)
    if (!target || !('url' in target)) problems.push(`signIn notice link "${link.label}": "${link.href}" is no https: URL, which the sign-in page opens in a new tab`)
  }
  if (problems.length > 0) throw new Error(`The shell does not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}
