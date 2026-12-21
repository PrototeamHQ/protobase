import type { ResourceModel } from '@protobase/schema'
import { templatePlaceholders } from '@protobase/schema/internal'
import { isScopeField } from './check-condition'
import { countedResource, parseCondition } from './condition'
import { isReaderPath, scopeComparisonProblems } from './condition-reader'
import type { LayoutNode } from './node'
import { resolveScopePath } from './scope-lookup'
import { isFormState, isStatePath, statePathProblem } from './state-paths'
import type { Scope } from './walk'

// What an Action's own dialog and success line name. Its dialog's answers (`@form.<input>`) and its calls' (`@data`)
// are the action's to have, which only its view knows; the reader is always theirs to read. The rest is read where the
// button sits, as a Show's condition is: the record's fields, through relations and counts, `@root` and the address.

type ActionPathInput = { models: Record<string, ResourceModel>; scope: Scope; params: ReadonlySet<string> }

/** Problems of the paths an `Action`'s `submit`, `submitDisabled` and `ran` name. */
export const actionPathProblems = (node: LayoutNode, { models, scope, params }: ActionPathInput): string[] => {
  const problems: string[] = []
  const resolve = (path: string) => resolveScopePath(path, { models, scope, params, mode: 'relations' })
  const isField = isScopeField({ models, scope, params })
  const named = (prop: string, path: string) => {
    if (path.startsWith('@data.') || isReaderPath(path)) return
    if (path.startsWith('@form.') || isStatePath(path)) {
      const [variable, ...names] = path.split('.')
      const problem = variable === '@form' && !isFormState(names[0]) ? undefined : statePathProblem(variable!.slice(1), names, path)
      if (problem) problems.push(`${prop}: ${problem}`)
      return
    }
    const counted = countedResource(path, isField)
    if (counted !== undefined) {
      if (!models[counted]) problems.push(`${prop}: "${path}" counts "${counted}", which is not a resource`)
      return
    }
    const resolved = resolve(path)
    if (!resolved.ok) problems.push(`${prop}: ${resolved.message}`)
  }
  const condition = (prop: string, when: string) => {
    const parsed = parseCondition(when)
    if (!parsed.ok) return problems.push(`${prop}: not a valid condition: ${parsed.message}`)
    const compared = scopeComparisonProblems(parsed.ast, (name) => {
      const resolved = resolve(name)
      return resolved.ok && resolved.kind === 'field'
    })
    for (const problem of compared.problems) problems.push(`${prop}: ${problem}`)
    for (const path of parsed.paths) if (!compared.named.has(path)) named(prop, path)
  }
  if (typeof node.props.submitDisabled === 'string') condition('submitDisabled', node.props.submitDisabled)
  for (const prop of ['submit', 'ran']) {
    const value = node.props[prop]
    if (typeof value === 'string') for (const path of templatePlaceholders(value)) named(prop, path)
    if (!Array.isArray(value)) continue
    for (const [at, line] of value.entries()) {
      if (typeof line !== 'object' || line === null || Array.isArray(line)) continue
      const { when, text } = line as { when?: unknown; text?: unknown }
      if (typeof when === 'string') condition(`${prop} ${at + 1}`, when)
      if (typeof text === 'string') for (const path of templatePlaceholders(text)) named(`${prop} ${at + 1}`, path)
    }
  }
  return problems
}
