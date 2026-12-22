import type { FieldModel, ResourceModel } from '@protobase/schema'
import { countedResource, parseCondition } from './condition'
import { isReaderPath, scopeComparisonProblems } from './condition-reader'
import { isStatePath } from './state-paths'
import { resolveFieldPath } from './field-path'
import { sampleSlots } from './filter-slots'
import { resolveScopePath } from './scope-lookup'
import type { Scope } from './walk'

type Models = Record<string, ResourceModel>

/** Whether a condition's name reads what the form around it holds, `@form.<name>` or `@data.<name>`, rather than a record or a count. */
export const isFormPath = (path: string) => /^@(form|data)\./.test(path)

/** Whether a condition's name reads the page's address, `@params.<name>`, which a SelectInput sets or the Page reads. */
export const isParamPath = (path: string) => path.startsWith('@params.')

export type ConditionInput = { models: Models; scope: Scope; params: ReadonlySet<string> }

/** Whether `name` is a field of any record around the condition, which a bare name in it may read. */
export const isScopeField = ({ models, scope }: ConditionInput) => (name: string) =>
  [scope.root, ...scope.stack.map((frame) => frame.resource)].some((resource) => resource !== undefined && Object.hasOwn(models[resource]?.fields ?? {}, name))

/** Why a field a condition names alone cannot stand alone: only a boolean tests true by its name. */
export const bareFieldProblem = (name: string, field: FieldModel | undefined) =>
  field === undefined || field.type === 'boolean' ? undefined : `"when" names "${name}" alone, which tests that it is true, but it is no boolean field: compare it, as ${name} = '...', or test that it is set, as ${name}:*`

// The resource a path counts, when `resource` is the record around the condition and the path is no field of it.
const countedBy = (models: Models, resource: string | undefined, path: string) => countedResource(path, (first) => Object.hasOwn((resource === undefined ? undefined : models[resource])?.fields ?? {}, first))

/**
 * What a view's `when` condition names that the models do not have: a syntax error, a resource it counts that is not
 * one, a field path of `resource`, the record around it, that does not resolve. Without a record, it can only count
 * records and read `@user.<name>`.
 */
export const conditionProblems = (when: string, resource: string | undefined, models: Models, checkedElsewhere: (path: string) => boolean = () => false, { own = false }: { own?: boolean } = {}): string[] => {
  const parsed = parseCondition(when)
  if (!parsed.ok) return [`"when" is not a valid condition: ${parsed.message}`]
  const compared = scopeComparisonProblems(parsed.ast, (name) => resource !== undefined && resolveFieldPath(models, resource, name).ok)
  return [...compared.problems, ...parsed.paths.filter((name) => !isReaderPath(name) && !checkedElsewhere(name) && !compared.named.has(name)).flatMap((name) => {
    // A view's condition reads records: state the app holds is the blocks', which read it where they draw
    if (isStatePath(name)) return [`"when" names "${name}", state the blocks of a page read; a view's condition reads its record`]
    const counted = countedBy(models, resource, name)
    // One read where the button or the change draws reads the record's own fields alone, never a count of others
    if (counted !== undefined && own) return [`"when" counts "${counted}", which is read where the record is: name its own fields only`]
    if (counted !== undefined) return models[counted] ? [] : [`"when" counts "${counted}", which is not a resource`]
    if (resource === undefined) return [`"when" names "${name}", but outside a record it can only count records, as "<resource>.count"`]
    const resolved = resolveFieldPath(models, resource, name)
    if (!resolved.ok) return [resolved.message]
    if (own && resolved.steps.length > 1) return [`"when" reads "${name}" through a relation, which is read where the record is: name its own fields only`]
    const bare = parsed.bare.includes(name) ? bareFieldProblem(name, resolved.steps.at(-1)?.field) : undefined
    return bare ? [bare] : []
  })]
}

/** Whether a caller whose `models` are all they may see can evaluate the condition: it parses and every name it uses is theirs. */
export const conditionReadable = (when: string, resource: string | undefined, models: Models): boolean => conditionProblems(when, resource, models).length === 0

/**
 * What a condition over a record names that the models do not have, as `conditionProblems`, where it may also read the
 * record page's own record of `root` as `@root.<field>`, such as a field change rule's.
 */
export const rootedConditionProblems = (when: string, resource: string, root: string | undefined, models: Models): string[] => {
  if (root !== undefined && !models[root]) return [`root: unknown resource "${root}"`]
  const isRooted = (path: string) => path.startsWith('@root.')
  const parsed = parseCondition(when)
  const rooted = parsed.ok ? parsed.paths.filter(isRooted) : []
  return [
    ...conditionProblems(when, resource, models, isRooted, { own: true }),
    ...rooted.flatMap((path) => {
      if (root === undefined) return [`"when" reads ${path}: name the record page's resource with root`]
      const resolved = resolveFieldPath(models, root, path.slice('@root.'.length))
      if (!resolved.ok) return [`"when" reads ${path}: ${resolved.message}`]
      return resolved.steps.length > 1 ? [`"when" reads ${path} through a relation, which is read where the record is: name the page record's own fields only`] : []
    }),
  ]
}

/**
 * What a layout's `when` condition names that the records around it do not have: a syntax error, a resource it counts that is
 * not one, or a name the Mustache lookup finds in no record around it. Its `{{path}}` slots resolve like any
 * placeholder. Returns the problems, and the warnings of names a nearer record shadows.
 */
export const conditionFindings = (when: string, input: ConditionInput): { problems: string[]; warnings: string[] } => {
  const { text, slots } = sampleSlots(when)
  const parsed = parseCondition(text)
  if (!parsed.ok) return { problems: [`"when" is not a valid condition: ${parsed.message}`], warnings: [] }
  const problems: string[] = []
  const warnings: string[] = []
  const lookup = (path: string, mode: 'stored' | 'relations') => {
    const resolved = resolveScopePath(path, { models: input.models, scope: input.scope, params: input.params, mode })
    if (!resolved.ok) problems.push(`"when": ${resolved.message}`)
    else if (resolved.kind === 'field' && resolved.shadows) warnings.push(`"when": ${resolved.shadows}`)
    if (!resolved.ok || resolved.kind !== 'field' || mode !== 'relations' || !parsed.bare.includes(path)) return
    const field = resolveFieldPath(input.models, resolved.context.resource, resolved.names.join('.'))
    const bare = field.ok ? bareFieldProblem(path, field.steps.at(-1)?.field) : undefined
    if (bare) problems.push(bare)
  }
  for (const slot of slots) lookup(slot.path, 'stored')
  // A scope path compared with a bare name reads the name as text: a field of the record goes first, and a text value
  // is quoted, so neither is mistaken for the other
  const compared = scopeComparisonProblems(parsed.ast, (name) => {
    const resolved = resolveScopePath(name, { models: input.models, scope: input.scope, params: input.params, mode: 'relations' })
    return resolved.ok && (resolved.kind === 'field' || resolved.kind === 'item')
  })
  problems.push(...compared.problems)
  const bareValues = compared.named
  // What the session says of the reader is always theirs to read
  for (const name of parsed.paths.filter((path) => !isReaderPath(path) && !bareValues.has(path))) {
    // What a form holds is no record's: a dialog's inputs, a create page's fields and their answers; nor is the page's address
    if (isFormPath(name) || isParamPath(name) || isStatePath(name)) {
      lookup(name, 'relations')
      continue
    }
    const counted = countedResource(name, isScopeField(input))
    if (counted !== undefined) {
      if (!input.models[counted]) problems.push(`"when" counts "${counted}", which is not a resource`)
      continue
    }
    if (input.scope.stack.length === 0 && input.scope.root === undefined) problems.push(`"when" names "${name}", but outside a record it can only count records, as "<resource>.count"`)
    else lookup(name, 'relations')
  }
  return { problems, warnings }
}

/** Whether a caller whose `models` are all they may see can evaluate a layout's condition where it sits. */
export const scopedConditionReadable = (when: string, input: ConditionInput): boolean => conditionFindings(when, input).problems.length === 0
