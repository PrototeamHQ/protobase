import { templatePlaceholders } from '@protobase/schema/internal'
import { isScopeField } from './check-condition'
import { countedResource, parseCondition } from './condition'
import { isReaderPath } from './condition-reader'
import { inlineFieldPaths, inlineFieldTypes } from './inline-fields'
import { cardBlockFields } from './card-blocks'
import { dataProps, type LayoutNode, type LayoutValue } from './node'
import { reads, type PlanContext, type Rows } from './plan-draft'
import { sampleSlots } from './filter-slots'
import { resolveScopePath, type PathMode } from './scope-lookup'
import type { Scope } from './walk'

// The fields a read needs are the ones drawn in its scope: each path an element reads of a record around it adds its
// first name to the read that holds that record. A name that follows a relation (`company_id.city`) reads the key,
// and the record it points at is read by the client as a record page reads it.

const strings = (value: LayoutValue | undefined): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

// A table's row button reads the table's own rows, not the records around it
const ownRowProps = (node: LayoutNode) => (node.type === 'Table' && typeof node.props.resource === 'string' ? ['button'] : [])

/** The `<resource>.count`s a condition names, and the paths it reads of the records around it. */
export const conditionPaths = (when: string, isField: (name: string) => boolean) => {
  const { text, slots } = sampleSlots(when)
  const parsed = parseCondition(text)
  if (!parsed.ok) return { counts: [], paths: slots.map((slot) => slot.path), stored: slots.map((slot) => slot.path) }
  const read = parsed.paths.filter((path) => !isReaderPath(path))
  const counts = read.flatMap((path) => countedResource(path, isField) ?? [])
  return { counts, paths: read.filter((path) => countedResource(path, isField) === undefined), stored: slots.map((slot) => slot.path) }
}

// Conditions over the records around the block, by the block that takes each: when it shows, a Progress's failed state,
// a Thread's working indicator, a Refresh's end, a Box marked current and what a form and its inputs are held by.
// Another block's prop of such a name, such as a FunctionData's `failed` lines, is text, whose fields are planned as
// any text's
const ownConditions: Readonly<Record<string, readonly string[]>> = {
  Progress: ['failed'],
  Thread: ['working'],
  Refresh: ['until'],
  Box: ['current'],
  Action: ['submitDisabled'],
  Form: ['submitDisabled', 'goWhen'],
  Input: ['disabled'],
  ChoiceButton: ['disabled'],
  Answered: ['focus'],
  Connect: ['connected'],
}
const conditionPropsOf = (node: LayoutNode) => ['when', ...(ownConditions[node.type] ?? [])]

// Those a prop holds inside: what a Form leaves out of its body, and when a FileInput sends its file on
const nestedConditions = (node: LayoutNode) => {
  if (node.type === 'Form') return strings(node.props.leaveOut)
  if (node.type === 'FileInput') return strings((node.props.send as { when?: LayoutValue } | undefined)?.when)
  return []
}

/** Adds every field `node` reads of the records around it to the reads that hold them. */
export const readScopeFields = (node: LayoutNode, scope: Scope, rows: Rows, context: PlanContext) => {
  const add = (path: string, mode: PathMode) => {
    const resolved = resolveScopePath(path, { models: context.models, scope, params: context.params, mode })
    if (resolved.ok && resolved.kind === 'field' && resolved.context.at !== 'root') reads(rows[resolved.context.at], resolved.names[0]!)
  }
  if (node.custom) return
  const conditionProps = conditionPropsOf(node)
  const skipped = new Set([...ownRowProps(node), ...conditionProps])
  for (const [name, value] of Object.entries(dataProps(node))) {
    if (skipped.has(name)) continue
    for (const text of strings(value)) for (const path of templatePlaceholders(text)) add(path, 'stored')
  }
  const field = isScopeField({ models: context.models, scope, params: context.params })
  const condition = (when: string) => {
    const { paths, stored } = conditionPaths(when, field)
    for (const path of paths) add(path, 'relations')
    for (const path of stored) add(path, 'stored')
  }
  for (const name of conditionProps) {
    const when = node.props[name]
    if (typeof when === 'string') condition(when)
  }
  nestedConditions(node).forEach(condition)
  // Text given as lines shows the first whose condition holds, so each line's condition reads the record too
  for (const value of Object.values(dataProps(node))) {
    if (!Array.isArray(value)) continue
    for (const line of value) if (typeof line === 'object' && line !== null && !Array.isArray(line) && typeof (line as { when?: unknown }).when === 'string') condition((line as { when: string }).when)
  }
  if (node.type === 'ProgressSteps' && typeof node.props.source === 'string') add(node.props.source, 'relations')
  if (inlineFieldTypes.has(node.type)) for (const path of inlineFieldPaths(node)) add(path, 'relations')
  for (const path of cardBlockFields(node)) add(path, 'relations')
  if (node.type === 'Field' || node.type === 'Diff' || node.type === 'CodeBlock' || node.type === 'FieldItems' || node.type === 'EditField') add(String(node.props.source), 'relations')
  if (node.type === 'CopyButton' && typeof node.props.source === 'string') add(node.props.source, 'relations')
  if (node.type === 'Stat' && node.props.resource === undefined && typeof node.props.field === 'string') add(node.props.field, 'relations')
  if (node.type === 'Progress') for (const value of [node.props.value, node.props.max]) if (typeof value === 'string') add(value, 'relations')
}

/** Adds the fields a `CardRow`'s rules read of each of its lines' records to its own read, where `inner` is a line's scope. */
export const readRowRuleFields = (node: LayoutNode, inner: Scope, innerRows: Rows, context: PlanContext) => {
  if (node.custom || node.type !== 'CardRow' || typeof node.props.rules !== 'string') return
  const field = isScopeField({ models: context.models, scope: inner, params: context.params })
  for (const path of conditionPaths(node.props.rules, field).paths) {
    const resolved = resolveScopePath(path, { models: context.models, scope: inner, params: context.params, mode: 'relations' })
    if (resolved.ok && resolved.kind === 'field' && resolved.context.at !== 'root') reads(innerRows[resolved.context.at], resolved.names[0]!)
  }
}

/** Adds every field a text child's `{{path}}`s read of the records around it, where `scope` is, to the reads that hold them. */
export const readTextFields = (text: string, scope: Scope, rows: Rows, context: PlanContext) => {
  for (const path of templatePlaceholders(text)) {
    const resolved = resolveScopePath(path, { models: context.models, scope, params: context.params, mode: 'stored' })
    if (resolved.ok && resolved.kind === 'field' && resolved.context.at !== 'root') reads(rows[resolved.context.at], resolved.names[0]!)
  }
}

/** Whether `node` changes the record nearest around it, so that record's read asks for its ETag. */
export const changesRecord = (node: LayoutNode) => !node.custom && (node.type === 'Action' || (node.type === 'ModalForm' && node.props.mode === 'edit' && node.props.recordKey === undefined))
