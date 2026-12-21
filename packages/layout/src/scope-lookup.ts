import { closest, distance } from 'fastest-levenshtein'
import type { ResourceModel } from '@protobase/schema'
import { parseTemplatePath, type TemplateVariable } from '@protobase/schema/internal'
import { resolveFieldPath } from './field-path'
import type { Scope } from './walk'
import { formStates, isFormState, statePathProblem } from './state-paths'

// Resolves a layout path against the records around it at build time, by the Mustache spec's context-stack lookup
// (interpolation.yml, sections.yml) and Handlebars' path expressions (`../`, `this`, `@root`, `@index`). Where Mustache
// renders a name no context has as empty, this refuses it, so a layout it accepts renders the same under Mustache rules.

type Models = Record<string, ResourceModel>

/** A context the lookup searches: a record of the stack, by its place in it, or the page's own record. */
export type ScopeContext = { at: number | 'root'; resource: string }

type Context = ScopeContext & { label: string; item?: true; answer?: true }

/**
 * What a path names: a field of a record around it (`names` the whole path, the first a field of `context`), the whole
 * record (`this`), or a data variable the renderer supplies. `shadows` is set when a bare name is a field of more than
 * one context, saying which one it reads and how to reach the others.
 */
export type ScopeResolution =
  | { ok: true; kind: 'field'; context: ScopeContext; names: string[]; shadows?: string }
  | { ok: true; kind: 'record'; context: ScopeContext }
  | { ok: true; kind: 'data'; variable: 'params' | 'form' | 'data' | 'now' | 'index' | 'first' | 'last' | 'action' | 'read' | 'reveal' | 'open' | 'dialog' | 'theme'; names: string[] }
  /** `@local.<format>.<field>`: a date or timestamp field, in a format in the reader's time zone. */
  | { ok: true; kind: 'moment'; format: string; field: Extract<ScopeResolution, { kind: 'field' }> }
  /** A `FieldItems` item, or a key of one (`names`), which no model describes. */
  | { ok: true; kind: 'item'; names: string[] }
  | { ok: false; message: string }

/**
 * How the names after the first are read: `stored` from the stored value only, as a placeholder does (a JSON field's
 * keys), or `relations` through relations to the records they point at, as a condition does (`plan.name`).
 */
export type PathMode = 'stored' | 'relations'

export type LookupInput = {
  models: Models
  scope: Scope
  /** The page parameters a `SelectInput source` declares on the page, which `@params.<name>` reads. */
  params: ReadonlySet<string>
  mode: PathMode
}

// The contexts outermost first: the page's record at the bottom of the stack, as Mustache's root is.
const contextsOf = (scope: Scope): Context[] => [
  ...(scope.root === undefined ? [] : [{ at: 'root' as const, resource: scope.root, label: `${scope.root} (@root)` }]),
  // A record frame without a resource was refused by the structure check already; it still counts for `../`
  ...scope.stack.map((frame, at): Context => ({ at, resource: frame.resource ?? '', label: frame.item ? `the items of ${frame.block}` : (frame.resource ?? frame.block), ...(frame.item && { item: true as const }), ...(frame.answer && { answer: true as const }) })),
]

const hasField = (models: Models, resource: string, name: string) => Object.hasOwn(models[resource]?.fields ?? {}, name)

// What the names after the first may be: a stored placeholder reads only into a JSON value; a condition follows relations.
const restProblem = (models: Models, resource: string, names: string[], mode: PathMode): string | undefined => {
  if (names.length === 1) return
  if (mode === 'relations') {
    const resolved = resolveFieldPath(models, resource, names.join('.'))
    return resolved.ok ? undefined : resolved.message
  }
  const field = models[resource]!.fields[names[0]!]!
  if (field.type === 'json') return
  if (field.type === 'relation') return `"${names.join('.')}" goes through the relation ${names[0]}, but a placeholder reads the record's stored values; write ${names[0]} for its key`
  return `"${names.join('.')}" reads into ${names[0]}, a ${field.type} field of ${resource}, which holds no names`
}

// The ways to write `name` for a context other than the one it resolves to: `../` up to it, and `@root.` for the root.
const reachOf = (contexts: Context[], index: number, name: string) => {
  const up = contexts.length - 1 - index
  const parent = up > 0 ? [`${'../'.repeat(up)}${name}`] : []
  return contexts[index]!.at === 'root' ? [...parent, `@root.${name}`] : parent
}

const fieldNames = (models: Models, contexts: Context[]) => [...new Set(contexts.flatMap((context) => Object.keys(models[context.resource]?.fields ?? {})))]

// The field a typo most likely meant, when one is close enough to say so.
const suggestion = (name: string, names: string[]) => {
  if (names.length === 0) return ''
  const near = closest(name, names)
  return distance(name, near) <= Math.max(2, Math.floor(name.length / 3)) ? `; did you mean ${near}?` : ''
}

// The type of the field a resolved path ends on: the last of its names, through the relations it goes through
const fieldTypeOf = (models: Models, resolved: Extract<ScopeResolution, { kind: 'field' }>) => {
  if (resolved.names.length === 1) return models[resolved.context.resource]?.fields[resolved.names[0]!]?.type
  const through = resolveFieldPath(models, resolved.context.resource, resolved.names.join('.'))
  return through.ok ? through.steps.at(-1)?.field.type : undefined
}

const outside = 'needs a record around it: put it inside a RecordCard, a CardRow or a RecordRepeater'

const dataVariable = (path: { variable: TemplateVariable; names: string[] }, text: string, input: LookupInput): ScopeResolution => {
  const { scope, params, models, mode } = input
  if (path.variable === 'root') {
    if (scope.root === undefined) return { ok: false, message: `"${text}": @root is the page's own record, and this page has none` }
    const context = { at: 'root' as const, resource: scope.root }
    if (path.names.length === 0) return { ok: true, kind: 'record', context }
    if (!hasField(models, scope.root, path.names[0]!)) return { ok: false, message: `"${text}": "${path.names[0]}" is no field of ${scope.root} (@root)${suggestion(path.names[0]!, Object.keys(models[scope.root]?.fields ?? {}))}` }
    const rest = restProblem(models, scope.root, path.names, mode)
    return rest ? { ok: false, message: rest } : { ok: true, kind: 'field', context, names: path.names }
  }
  if (path.variable === 'params') {
    const [name, ...more] = path.names
    if (name === undefined || more.length > 0) return { ok: false, message: `"${text}": @params takes one parameter's name, such as @params.window` }
    return params.has(name) ? { ok: true, kind: 'data', variable: 'params', names: [name] } : { ok: false, message: `"${text}": no SelectInput source="${name}" on the page sets @params.${name}, and its Page does not read it: <Page params={['${name}']}>` }
  }
  if (path.variable === 'form') {
    const [name, ...more] = path.names
    if (!scope.form) return { ok: false, message: `"${text}": @form reads a dialog's inputs or a create page's fields, and this is neither` }
    // The form's own state, such as @form.valid, or the problem shown under one of its inputs, @form.errors.<input>
    if (isFormState(name)) {
      const problem = statePathProblem('form', path.names, text)
      if (problem) return { ok: false, message: problem }
      if ((name === 'errors' || name === 'has' || name === 'ok') && !scope.form.inputs.has(more[0]!)) return { ok: false, message: `"${text}": no input of the form is named "${more[0]}"${suggestion(more[0]!, [...scope.form.inputs])}` }
      return { ok: true, kind: 'data', variable: 'form', names: path.names }
    }
    if (name === undefined || more.length > 0) return { ok: false, message: `"${text}": @form takes one input's name, such as @form.from, or one of ${formStates.join(', ')}` }
    return scope.form.inputs.has(name) ? { ok: true, kind: 'data', variable: 'form', names: [name] } : { ok: false, message: `"${text}": no input of the form is named "${name}"${suggestion(name, [...scope.form.inputs, ...formStates])}` }
  }
  if (path.variable === 'data') {
    const [name] = path.names
    if (!scope.form) return { ok: false, message: `"${text}": @data reads the function reads of a dialog or a create page, and this is neither` }
    if (name === undefined) return { ok: false, message: `"${text}": @data takes a function read's name, such as @data.preview.number` }
    return scope.form.data.has(name) ? { ok: true, kind: 'data', variable: 'data', names: path.names } : { ok: false, message: `"${text}": no <FunctionData> or input of the form is named "${name}"${suggestion(name, [...scope.form.data])}` }
  }
  // State the app holds: its shape here, its action's or read's name with the page (`stateNameProblems`)
  if (path.variable === 'action' || path.variable === 'read' || path.variable === 'reveal' || path.variable === 'open' || path.variable === 'dialog' || path.variable === 'theme') {
    const problem = statePathProblem(path.variable, path.names, text)
    return problem ? { ok: false, message: problem } : { ok: true, kind: 'data', variable: path.variable, names: path.names }
  }
  if (path.variable === 'now') return { ok: true, kind: 'data', variable: 'now', names: path.names }
  if (path.variable === 'local') {
    const [format, ...field] = path.names
    const inner = resolveScopePath(field.join('.'), input)
    if (!inner.ok) return { ok: false, message: `"${text}": ${inner.message}` }
    if (inner.kind !== 'field') return { ok: false, message: `"${text}": @local writes a date or timestamp field of a record around it in the reader's time zone, and ${field.join('.')} is none` }
    const type = fieldTypeOf(models, inner)
    if (type !== 'date' && type !== 'timestamp') return { ok: false, message: `"${text}": @local writes a date or timestamp field in the reader's time zone, and ${field.join('.')} is ${type ?? 'no field'}` }
    if (type === 'date' && format !== 'date') return { ok: false, message: `"${text}": ${field.join('.')} is a date, which has no time of day; write @local.date.${field.join('.')}` }
    return { ok: true, kind: 'moment', format: format!, field: inner }
  }
  if (!scope.stack.some((frame) => frame.repeated)) return { ok: false, message: `"${text}": @${path.variable} counts the rows of a CardRow or RecordRepeater, and this sits in none` }
  return { ok: true, kind: 'data', variable: path.variable, names: [] }
}

/** Resolves `text`, a path as a placeholder or `source` holds it, against the records around it. */
export const resolveScopePath = (text: string, input: LookupInput): ScopeResolution => {
  const path = parseTemplatePath(text)
  if (!path) return { ok: false, message: `"${text}" is no path; write a field's name, ../name, this.name, @root.name, @params.name, @form.name, @data.name, @index, @first or @last` }
  if (path.kind === 'data') return dataVariable(path, text, input)
  const { models, mode } = input
  const contexts = contextsOf(input.scope)
  if (contexts.length === 0) return { ok: false, message: `"${text}" ${outside}` }
  const [first] = path.names
  // `../` and `this` read one context, and no stack search: Handlebars' path expressions
  if (path.explicit) {
    const index = contexts.length - 1 - path.up
    if (index < 0) return { ok: false, message: `"${text}" goes up past the outermost record around it` }
    const context = contexts[index]!
    if (context.item) return { ok: true, kind: 'item', names: path.names }
    if (first === undefined) return { ok: true, kind: 'record', context: { at: context.at, resource: context.resource } }
    if (!hasField(models, context.resource, first)) return { ok: false, message: `"${text}": "${first}" is no field of ${context.label}${suggestion(first, Object.keys(models[context.resource]?.fields ?? {}))}` }
    const rest = restProblem(models, context.resource, path.names, mode)
    return rest ? { ok: false, message: rest } : { ok: true, kind: 'field', context: { at: context.at, resource: context.resource }, names: path.names }
  }
  // A bare name: the top context, then each lower one, then the root; the rest of a dotted name only from there. An
  // item has no model, so it may hold any name: one no record has is read from it
  const found = contexts.flatMap((context, index) => (!context.item && hasField(models, context.resource, first!) ? [index] : [])).reverse()
  const item = contexts.findLastIndex((context) => context.item)
  // A function's answer has no model and holds what it answers: a bare name nearer than any record reads it, as Mustache would
  if (item >= 0 && contexts[item]!.answer && !found.some((index) => index > item)) return { ok: true, kind: 'item', names: path.names }
  if (found.length === 0 && item >= 0) return { ok: true, kind: 'item', names: path.names }
  if (found.length === 0) {
    const searched = [...contexts].reverse().map((context) => context.label).join(', ')
    return { ok: false, message: `"${first}" is no field of ${searched}${suggestion(first!, fieldNames(models, contexts))}` }
  }
  const [nearest, ...others] = found
  const context = contexts[nearest!]!
  const rest = restProblem(models, context.resource, path.names, mode)
  if (rest) return { ok: false, message: rest }
  // An item nearer than the record may hold the name too, and Mustache would read it from there
  const nearerItem = item > nearest! ? [`write ${'../'.repeat(contexts.length - 1 - item)}this.${first} for an item's, if it has one`] : []
  const ways = [...nearerItem, ...others.map((index) => `write ${reachOf(contexts, index, first!).join(' or ')} for the one of ${contexts[index]!.label}`)]
  const shadows = ways.length === 0 ? undefined : `"${first}" resolves to ${context.label}; ${ways.join(', ')}`
  return { ok: true, kind: 'field', context: { at: context.at, resource: context.resource }, names: path.names, ...(shadows && { shadows }) }
}
