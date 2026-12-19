import { isReaderPath, parseCondition, treeFindings, type PageCheckInput, type ShellModel } from '@protobase/layout'
import type { ActionModel, FlowStep } from '@protobase/schema'
import { addressErrors, addressPlaceholders, goTarget, stepPaths, templatePlaceholders } from '@protobase/schema/internal'

// The shell is checked as the server starts: its trees as a page's tree outside a record, its actions as ones that run on
// no record, whose `when` the server decides for each caller from the session alone, and the functions its actions and
// the sign-in page's codes call.

type ShellCheck = PageCheckInput & { pages: ReadonlySet<string>; functions: ReadonlySet<string>; publicFunctions: ReadonlySet<string> }

// A condition the server decides per caller, in `/meta`: one that reads what the session says, `@user.*` and `@session.*`
const whenProblems = (when: string | undefined) => {
  if (when === undefined) return []
  const parsed = parseCondition(when)
  if (!parsed.ok) return [`"when" is not a valid condition: ${parsed.message}`]
  const other = parsed.paths.filter((path) => !isReaderPath(path))
  if (other.length > 0 || /\bnow\s*\(/.test(when) || when.includes('{{')) return [`"when" names ${other.length > 0 ? other.map((path) => `"${path}"`).join(', ') : 'the time or a slot'}, but a shell action is on no record: its condition reads only @user.* and @session.*`]
  return []
}

// A flow's slots read only what its calls before them answered, `{{@data.<name>.<key>}}`, as nothing else is around it
const flowProblems = (steps: readonly FlowStep[], input: ShellCheck) => {
  const named = new Set<string>()
  return steps.flatMap((step, index) => {
    const at = `step ${index + 1}`
    if ('dialog' in step) return [`${at}: a shell action opens no dialog, as no resource is around it; run its calls and go`]
    const unread = stepPaths(step).filter((path) => !named.has(path.split('.')[1] ?? '') || !path.startsWith('@data.'))
    const problems = unread.map((path) => `${at}: {{${path}}} reads nothing: a shell action's slots read what an earlier call answered, as {{@data.<name>.<key>}}`)
    if ('call' in step) {
      if (!input.functions.has(step.call)) problems.push(`${at}: calls "${step.call}", which is no API function of the app`)
      if (step.name !== undefined) named.add(step.name)
    }
    if ('go' in step && typeof step.go === 'object') problems.push(...addressErrors(step.go, { models: input.models, pages: input.pages, ...(input.createPages && { createPages: input.createPages }), placeholderError: () => undefined }).map((error) => `${at}: go: ${error}`))
    return problems
  })
}

const actionProblems = (action: ActionModel, input: ShellCheck): string[] => {
  const { run } = action
  const own = whenProblems(action.when)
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
  const trees = [...shell.topBar.map((tree) => ({ at: 'topBar', tree })), ...shell.banner.map((tree) => ({ at: 'banner', tree }))]
  for (const { at, tree } of trees) {
    const found = treeFindings(tree, input)
    problems.push(...found.problems.map((problem) => `${at}: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `${at}: ${warning}`))
  }
  for (const action of shell.actions) problems.push(...actionProblems(action, input).map((problem) => `action "${action.name}": ${problem}`))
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
