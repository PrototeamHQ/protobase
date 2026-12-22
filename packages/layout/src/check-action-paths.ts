import type { ResourceModel } from '@protobase/schema'
import { templatePlaceholders } from '@protobase/schema/internal'
import { isScopeField } from './check-condition'
import { countedResource, parseCondition } from './condition'
import { isReaderPath, scopeComparisonProblems } from './condition-reader'
import type { LayoutNode } from './node'
import { resolveScopePath, type PathMode } from './scope-lookup'
import { isFormState, isStatePath, statePathProblem } from './state-paths'
import type { Scope } from './walk'

// What an Action's own dialog and success line name. Its dialog's answers (`@form.<input>`) and its calls' (`@data`)
// are the action's to have, which only its view knows (`ActionReads`). The rest is read where the button sits: what holds
// the button as a Show's condition is, through relations, counts and what the session says of the reader, and the texts,
// their conditions included, as any line a block draws, from the values the records around it hold.

/** What a named action's own dialogs and calls give: the inputs they ask, and the answers they read, `@data.<name>`. */
export type ActionReads = { inputs: ReadonlySet<string>; data: ReadonlySet<string> }

type ActionPathInput = { models: Record<string, ResourceModel>; scope: Scope; params: ReadonlySet<string>; reads?: ActionReads }

/** Problems of the paths an `Action`'s `submit`, `submitDisabled` and `ran` name. */
export const actionPathProblems = (node: LayoutNode, { models, scope, params, reads }: ActionPathInput): string[] => {
  const problems: string[] = []
  const resolve = (path: string, mode: PathMode) => resolveScopePath(path, { models, scope, params, mode })
  const isField = isScopeField({ models, scope, params })
  const named = (prop: string, path: string, mode: PathMode) => {
    const [variable, ...names] = path.split('.')
    const own = variable === '@data' ? reads?.data : reads?.inputs
    if (variable === '@data' || (variable === '@form' && !isFormState(names[0]))) {
      // A form or a read around the button is its to read too
      if (own === undefined || own.has(names[0] ?? '') || resolve(path, mode).ok) return
      problems.push(variable === '@data' ? `${prop}: "${path}": action "${String(node.props.name)}" has no named call or read "${names[0]}"` : `${prop}: "${path}": action "${String(node.props.name)}" asks no input "${names[0]}"`)
      return
    }
    if (variable === '@form' || isStatePath(path)) {
      const problem = statePathProblem(variable!.slice(1), names, path)
      if (problem) problems.push(`${prop}: ${problem}`)
      return
    }
    if (mode === 'relations' && isReaderPath(path)) return
    const counted = mode === 'relations' ? countedResource(path, isField) : undefined
    if (counted !== undefined) {
      if (!models[counted]) problems.push(`${prop}: "${path}" counts "${counted}", which is not a resource`)
      return
    }
    const resolved = resolve(path, mode)
    if (!resolved.ok) problems.push(`${prop}: ${resolved.message}`)
  }
  const condition = (prop: string, when: string, mode: PathMode) => {
    const parsed = parseCondition(when)
    if (!parsed.ok) return problems.push(`${prop}: not a valid condition: ${parsed.message}`)
    const compared = scopeComparisonProblems(parsed.ast, (name) => {
      const resolved = resolve(name, mode)
      return resolved.ok && (resolved.kind === 'field' || resolved.kind === 'item')
    })
    for (const problem of compared.problems) problems.push(`${prop}: ${problem}`)
    for (const path of parsed.paths) if (!compared.named.has(path)) named(prop, path, mode)
  }
  if (typeof node.props.submitDisabled === 'string') condition('submitDisabled', node.props.submitDisabled, 'relations')
  for (const prop of ['submit', 'ran']) {
    const value = node.props[prop]
    if (typeof value === 'string') for (const path of templatePlaceholders(value)) named(prop, path, 'stored')
    if (!Array.isArray(value)) continue
    for (const [at, line] of value.entries()) {
      if (typeof line !== 'object' || line === null || Array.isArray(line)) continue
      const { when, text } = line as { when?: unknown; text?: unknown }
      if (typeof when === 'string') condition(`${prop} ${at + 1}`, when, 'stored')
      if (typeof text === 'string') for (const path of templatePlaceholders(text)) named(`${prop} ${at + 1}`, path, 'stored')
    }
  }
  return problems
}
