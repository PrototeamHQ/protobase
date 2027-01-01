import { fieldControlProblem } from './create-page'
import { checkOrderBy, parseOrderBy, type AppAddress, type ResourceModel } from '@protobase/schema'
import { actionProblem, addressErrors, fieldRefsIn, goError, rowButtonErrors, templatePlaceholders } from '@protobase/schema/internal'
import { pageFormProblems } from './page-form-check'
import { formPickProblems, type PicksOf } from './pick-checks'
import { chartProblems } from './check-chart'
import { focusCheckProblems } from './check-focus'
import { timelineProblems } from './check-timeline'
import { graphProblems } from './check-graph'
import { compileReadPlan } from './compile-read-plan'
import { readsOf } from './plan-block'
import { declaredParams } from './declared-params'
import type { BlockReads } from './block-specs'
import { conditionFindings } from './check-condition'
import { listModelProblems } from './check-list-models'
import { composerProblems, threadProblems } from './check-conversation'
import { pathFindings, textChildFindings } from './check-paths'
import { choiceFilterProblems } from './check-param-filters'
import { chosenParams, pageInputs, type SelectInputProps } from './page-params'
import { resolveFieldPath } from './field-path'
import { sampledReadFilterErrors } from './sampled-read-filter'
import { resolveScopePath } from './scope-lookup'
import { settingsProblems } from './settings'
import { columnName, type TableColumn } from './table-columns'
import { treeProblems } from './table-tree'
import { diffNotesOf, diffNotesProblems } from './diff-notes'
import { inlineFieldPaths, inlineFieldTypes } from './inline-fields'
import { cardBlockFields } from './card-blocks'
import { dataProps, type LayoutNode } from './node'
import type { PageModel } from './page'
import { functionChoicesOf, secretInputNames, treeScope } from './form-inputs'
import { functionItemsOf } from './items-input'
import { frameTreeProblems } from './check-frame'
import { isFrameNode } from './frame-node'
import { revealProblems } from './check-reveal'
import { actsOnList, childScope, innermost, label, walkTree, type Scope } from './walk'
import { shownFileProblems } from './shown-file'
import { actionBlockProblems } from './check-action-block'
import type { ActionReads } from './check-action-paths'

export type PageCheckInput = {
  models: Record<string, ResourceModel>
  /** The named actions of a resource, from all of its views. */
  actions: (resource: string) => ReadonlySet<string>
  /** The names of the inputs of a resource's action, which an `Action` block may word; its wording goes unchecked without them. */
  actionInputs?: (resource: string, action: string) => ReadonlySet<string>
  /** What a resource's action asks and answers in its dialogs and calls, which its `Action` block reads; unchecked without. */
  actionReads?: (resource: string, action: string) => ActionReads | undefined
  /** The composed pages' names, which links may go to; `checkPages` fills them in. */
  pages?: ReadonlySet<string>
  /** The resources whose view opens a create page, which a create link may give values of any name. */
  createPages?: ReadonlySet<string>
  /** The app's API functions, which an `Image` draws; its function goes unchecked without them. */
  functions?: ReadonlySet<string>
  /** What each API function's `picks` take, which a `RecordInput` with `can` is sent to; unchecked without. */
  picks?: PicksOf
  /** The computed reveals of a resource (`.reveals()`), which a `Reveal` shows; a name that is no field goes unchecked without them. */
  reveals?: (resource: string) => ReadonlySet<string>
  /** Whether a name a nearer record shadows fails the check, as `protobase build --strict` makes it, instead of warning. */
  strict?: boolean
  /** Whether a `Link` may lead anywhere, as in a source's dialog, whose links out of the source the app draws as such. */
  anyLinks?: boolean
}

// A filter with `{{path}}` slots is checked with a stand-in for each, its `related()` terms against `models`.
const filterProblem = (models: Record<string, ResourceModel>, model: ResourceModel, source: string) => {
  const errors = sampledReadFilterErrors(models, model, source)
  return errors.length === 0 ? undefined : errors.join('; ')
}

const sortProblem = (model: ResourceModel, source: string) => {
  const parsed = parseOrderBy(source)
  if (!parsed.ok) return parsed.errors.map((error) => error.message).join('; ')
  const checked = checkOrderBy(model, parsed.items)
  return checked.ok ? undefined : checked.errors.map((error) => error.message).join('; ')
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * The resource an element reads or writes: its own `resource` prop, the list around a `Table` or an `Action` without
 * one, or the record nearest around it, the record page's own at the bottom.
 */
export const elementResource = (node: LayoutNode, scope: Scope) =>
  text(node.props.resource) ?? ((!node.custom && node.type === 'Table') || actsOnList(node, scope) ? scope.list?.resource : (innermost(scope)?.resource ?? scope.root))

/** Why a link's `{{path}}` cannot be filled where it sits, through the records around it; `undefined` when it can. */
export const linkPlaceholderError = (models: Record<string, ResourceModel>, scope: Scope, params: ReadonlySet<string>) => (path: string) => {
  const resolved = resolveScopePath(path, { models, scope, params, mode: 'stored' })
  return resolved.ok ? undefined : resolved.message
}

/** The page parameters the page's `SelectInput`s declare, and those its `Page` reads from the address, which `@params.<name>` reads. */
export const pageParams = (tree: LayoutNode) => {
  const params = new Set<string>(declaredParams(tree))
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'SelectInput' && typeof node.props.source === 'string') params.add(node.props.source)
  })
  return params
}

type NodeInput = PageCheckInput & { params: ReadonlySet<string>; inputs: ReadonlyMap<string, SelectInputProps>; chosen: ReadonlySet<string>; warn: (warning: string) => void }

const nodeProblems = (node: LayoutNode, scope: Scope, input: NodeInput): string[] => {
  const { models, actions, pages, createPages, functions, reveals, anyLinks, params, inputs, chosen, warn } = input
  const problems: string[] = []
  const resource = elementResource(node, scope)
  const own = text(node.props.resource)
  if (own !== undefined && !models[own]) return [`unknown resource "${own}"`]
  const model = resource === undefined ? undefined : models[resource]
  const reads = node.type === 'Action' && resource !== undefined && actions(resource).has(String(node.props.name)) ? input.actionReads?.(resource, String(node.props.name)) : undefined
  const placed = pathFindings(node, scope, { models, params, chosen, ...(reads && { reads }) })
  problems.push(...placed.problems)
  placed.warnings.forEach(warn)
  // A field a block shows is found through the records around it, as a bare name in Mustache is
  const path = (name: string) => {
    if (innermost(scope) === undefined && scope.root === undefined) return
    const resolved = resolveScopePath(name, { models, scope, params, mode: 'relations' })
    if (!resolved.ok) problems.push(resolved.message)
    else if (resolved.kind === 'field' && resolved.shadows) warn(resolved.shadows)
  }
  // A condition a block draws by is read as it is written, so a value of the scope is named by its path, not a slot
  const drawnBy = (prop: string, when: unknown, at = scope) => {
    if (typeof when !== 'string') return
    if (templatePlaceholders(when).length > 0) problems.push(`${prop}: takes no {{…}}; name the path itself, as id = @root.plan`)
    else condition(when, `${prop}: `, at)
  }
  const condition = (when: string, prefix = '', at = scope) => {
    const found = conditionFindings(when, { models, scope: at, params })
    problems.push(...found.problems.map((problem) => `${prefix}${problem}`))
    found.warnings.forEach((warning) => warn(`${prefix}${warning}`))
  }
  if (own !== undefined && model) {
    const filter = text(node.props.filter)
    const sort = text(node.props.sort)
    // A filter fed by page parameters is checked with each of their values, which a stand-in may not fit, such as a duration
    const choiceErrors = filter === undefined ? undefined : choiceFilterProblems(models, model, filter, inputs)
    const filterError = filter === undefined || choiceErrors ? undefined : filterProblem(models, model, filter)
    const sortError = sort === undefined ? undefined : sortProblem(model, sort)
    if (filterError) problems.push(`filter: ${filterError}`)
    problems.push(...(choiceErrors ?? []))
    if (sortError) problems.push(`sort: ${sortError}`)
  }
  if (inlineFieldTypes.has(node.type)) inlineFieldPaths(node).forEach(path)
  cardBlockFields(node).forEach(path)
  switch (node.type) {
    case 'Field':
    case 'CodeBlock':
      path(String(node.props.source))
      break
    case 'CopyButton':
      if (text(node.props.source) !== undefined) path(String(node.props.source))
      break
    case 'Diff': {
      path(String(node.props.source))
      const notes = diffNotesOf(node)
      const list = scope.list?.resource === undefined ? undefined : models[scope.list.resource]
      if (notes && list) problems.push(...diffNotesProblems(notes, list))
      break
    }
    case 'Stat':
      if (text(node.props.field) !== undefined) path(String(node.props.field))
      break
    case 'Chart':
      if (model) problems.push(...chartProblems(node, model))
      break
    case 'Timeline':
      if (model) problems.push(...timelineProblems(node, model))
      break
    case 'Graph':
      problems.push(...graphProblems(node, models, inputs))
      break
    case 'Progress':
      for (const name of [node.props.value, node.props.max]) if (typeof name === 'string') path(name)
      drawnBy('failed', node.props.failed)
      break
    // Where a list's rules go reads each line's record, as its children do
    case 'CardRow':
      drawnBy('rules', node.props.rules, childScope(node, scope))
      if (node.props.rules !== undefined && node.props.layout !== 'list') problems.push('rules: only a list parts its lines by rules; give it layout="list"')
      break
    case 'Table':
      for (const column of ((node.props.columns as TableColumn[] | undefined) ?? []).map(columnName)) {
        if (model && !Object.hasOwn(model.fields, column)) problems.push(`unknown column "${column}" on ${model.name}`)
      }
      if (model) problems.push(...treeProblems(node.props, model))
      if (model && node.props.button !== undefined) problems.push(...rowButtonErrors(node.props.button, model, { models, pages, createPages }).map((error) => `button: ${error}`))
      break
    case 'RecordCards':
      for (const prop of ['cardWidth', 'minWidth']) {
        if (node.props[prop] !== undefined && node.props.layout !== 'carousel') problems.push(`"${prop}" sizes the cards of a carousel; set layout to 'carousel' or leave it out`)
      }
      for (const name of (node.props.fields as string[] | undefined) ?? []) {
        const resolved = own === undefined ? undefined : resolveFieldPath(models, own, name)
        if (resolved && !resolved.ok) problems.push(resolved.message)
      }
      for (const name of (node.props.cardActions as string[] | undefined) ?? []) {
        if (own !== undefined && !actions(own).has(name)) problems.push(`no action "${name}" on ${own}; declare it with view('${own}').actions(...)`)
      }
      break
    case 'ModalForm':
    case 'InPlaceForm':
      if (!model) break
      for (const name of node.props.fields as string[]) {
        const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
        if (!field) problems.push(`unknown field "${name}" on ${model.name}`)
        else if (field.readOnly || name === model.tenant) problems.push(`"${name}" is read-only on ${model.name}, so a form cannot set it`)
      }
      for (const name of Object.keys((node.props.values as Record<string, unknown> | undefined) ?? {})) {
        if (!Object.hasOwn(model.fields, name)) problems.push(`values: unknown field "${name}" on ${model.name}`)
      }
      break
    case 'Thread':
      if (model) problems.push(...threadProblems(node, models, model, { models, scope, params, chosen, inputs, warn: (warning) => warn(`calls: ${warning}`) }))
      if (node.props.working !== undefined) condition(String(node.props.working), 'working: ')
      break
    case 'Composer':
      if (model) problems.push(...composerProblems(node, model))
      break
    case 'Settings':
      if (model) problems.push(...settingsProblems(model, node.props.fields as string[] | undefined))
      break
    case 'Action':
      if (resource !== undefined && !actions(resource).has(String(node.props.name))) {
        problems.push(`no action "${node.props.name}" on ${resource}; declare it with view('${resource}').actions(...)`)
      }
      problems.push(...actionBlockProblems(node, scope, resource, input))
      break
    case 'ShownFile':
      problems.push(...shownFileProblems(node, scope, models))
      break
    case 'Form':
      problems.push(...pageFormProblems(node, scope, { models, ...(functions && { functions }) }))
      if (input.picks) problems.push(...formPickProblems(node, models, input.picks))
      break
    case 'FocusActions':
    case 'SearchPicker':
      problems.push(...focusCheckProblems(node, scope, { models, actions, ...(pages && { pages }), ...(createPages && { createPages }) }))
      break
    case 'Reveal':
      if (model) problems.push(...revealProblems(node, model, reveals))
      break
    case 'FileInput': {
      const send = node.props.send as { function?: unknown; failed?: { to?: AppAddress } } | undefined
      if (functions && send && typeof send.function === 'string' && !functions.has(send.function)) problems.push(`send: no function "${send.function}"; add functions/${send.function}.ts`)
      // The link it ends on leads where the app has, its slots reading the call's answer, unchecked as a form's go is
      if (send?.failed?.to && !anyLinks) problems.push(...addressErrors(send.failed.to, { models, pages, placeholderError: () => undefined, createPages }).map((error) => `send: failed: to: ${error}`))
      if (functions && node.props.function !== undefined && !functions.has(String(node.props.function))) problems.push(`no function "${node.props.function}"; add functions/${node.props.function}.ts`)
      break
    }
    case 'Image':
    case 'FunctionData':
    case 'Connect':
    case 'Call':
    case 'LogStream':
      if (functions && node.props.function !== undefined && !functions.has(String(node.props.function))) problems.push(`no function "${node.props.function}"; add functions/${node.props.function}.ts`)
      break
    case 'CreatePage': {
      if (functions && node.props.defaults !== undefined && !functions.has(String(node.props.defaults))) problems.push(`defaults: no function "${node.props.defaults}"; add functions/${node.props.defaults}.ts`)
      if (functions && node.props.call !== undefined && !functions.has(String(node.props.call))) problems.push(`call: no function "${node.props.call}"; add functions/${node.props.call}.ts`)
      if (functions && node.props.validate !== undefined && !functions.has(String(node.props.validate))) problems.push(`validate: no function "${node.props.validate}"; add functions/${node.props.validate}.ts`)
      const gone = node.props.go === undefined ? undefined : goError(node.props.go, node.props.newTab)
      if (gone) problems.push(`go: ${gone}`)
      if (node.props.call === undefined && (node.props.go !== undefined || node.props.answer !== undefined)) problems.push('answer and go follow a call: name the function it posts to with call')
      break
    }
    // It edits a field of the record around it, the nearest one: its own, of no relation, that the record can change
    case 'EditField': {
      const around = innermost(scope)?.resource ?? scope.root
      const name = String(node.props.source)
      const field = around === undefined ? undefined : models[around]?.fields[name]
      if (around === undefined) problems.push('sits in no record: put it in a record around it, such as a RecordCard, a RecordRepeater or a ShownFile, or on a record page')
      else if (!field) problems.push(`"${name}" is no field of ${around}, the record around it`)
      else if (field.readOnly) problems.push(`"${name}" is read-only on ${around}, so it cannot be edited in place`)
      const control = fieldControlProblem(node.props.control, field?.type)
      if (control) problems.push(control)
      break
    }
    // A create page's are checked against the resource it creates; a record page's show and edit the page's own record
    case 'FieldInput': {
      if (scope.root === undefined) break
      for (const prop of ['required', 'clears', 'disabled', 'regenerate']) if (node.props[prop] !== undefined) problems.push(`${prop}: a record page's FieldInput keeps the field's own rules; ${prop} sits on a create page's`)
      path(String(node.props.source))
      const control = fieldControlProblem(node.props.control, models[scope.root]?.fields[String(node.props.source)]?.type)
      if (control) problems.push(control)
      break
    }
    case 'Select':
    case 'Checklist': {
      const from = functionChoicesOf(node)
      if (functions && from !== undefined && !functions.has(from.function)) problems.push(`choices: no function "${from.function}"; add functions/${from.function}.ts`)
      // A checklist's boxes are all there to tick, page by page, not found by a search
      if (node.type === 'Checklist' && from?.search !== undefined) problems.push("choices: a checklist's function answers its boxes in pages, with no search")
      if (node.type === 'Checklist' && from !== undefined && node.props.all === true) problems.push('all: a checklist whose boxes come in pages cannot ask for every box')
      break
    }
    case 'ItemsInput': {
      const from = functionItemsOf(node)
      if (functions && from !== undefined && !functions.has(from.function)) problems.push(`items: no function "${from.function}"; add functions/${from.function}.ts`)
      // Only a list a slot gives needs telling when it is another one: a function's is, once its query reads otherwise
      if (from !== undefined && node.props.listKey !== undefined) problems.push('listKey: the items of a function are another list when its query or body changes; listKey is for a list one slot holds')
      if (from === undefined && node.props.itemKey !== undefined && node.props.listKey === undefined) problems.push('itemKey: name with listKey what the list belongs to, such as listKey="{{@form.host}}", as the same key may stand for another item in another list')
      // Whether an item is blocked reads the item, as its children do
      if (typeof node.props.blocked === 'string') {
        const found = conditionFindings(node.props.blocked, { models, scope: childScope(node, scope), params })
        problems.push(...found.problems.map((problem) => `blocked: ${problem}`))
      }
      if (secretInputNames({ ...node, type: 'Form' }).length > 0) problems.push("an item's inputs go with its value into the form's body; a secret input sits outside the ItemsInput")
      break
    }
    case 'RecordInput': {
      // An unknown resource is named as every block's is
      const target = models[String(node.props.resource)]
      if (target && target.primaryKey.length !== 1) problems.push(`resource: "${target.name}" has a key of several fields, which a picker cannot name`)
      else if (target && typeof node.props.can === 'string') {
        const problem = actionProblem(target, node.props.can)
        if (problem) problems.push(`can: ${problem}`)
      }
      break
    }
    case 'FunctionCall': {
      if (functions && !functions.has(String(node.props.function))) problems.push(`no function "${node.props.function}"; add functions/${node.props.function}.ts`)
      // What it waits for, empties and forgets its answer on are inputs of its form
      const again = node.props.again as { clears?: string[] } | undefined
      for (const prop of ['needs', 'clears', 'resetOn', 'again.clears']) {
        const listed = prop === 'again.clears' ? again?.clears : node.props[prop]
        const named = Array.isArray(listed) ? (listed as unknown[]).map(String) : []
        problems.push(...named.filter((input) => !scope.form?.inputs.has(input)).map((input) => `${prop}: "${input}" names no input of the form`))
      }
      break
    }
    case 'Link': {
      if (node.props.to !== undefined && !anyLinks) problems.push(...addressErrors(node.props.to as AppAddress, { models, pages, placeholderError: linkPlaceholderError(models, scope, params), createPages }).map((error) => `to: ${error}`))
      const via = node.props.via as { function?: unknown } | undefined
      if (functions && via && typeof via.function === 'string' && !functions.has(via.function)) problems.push(`via: no function "${via.function}"; add functions/${via.function}.ts`)
      break
    }
    case 'Show':
    case 'Match':
      condition(String(node.props.when))
      break
    case 'Box':
      drawnBy('current', node.props.current)
      break
    case 'Refresh':
      if (node.props.when !== undefined) condition(String(node.props.when))
      if (node.props.until !== undefined) condition(String(node.props.until), 'until: ')
      if (node.props.ranOut !== undefined && node.props.times === undefined) problems.push('"ranOut" shows once its "times" ran out; give it "times"')
      break
    case 'RelatedList':
    case 'LinkedRecords':
    case 'FieldItems':
    case 'LinkedRecord':
      problems.push(...listModelProblems(node, scope, { models, params }))
      break
  }
  return problems
}

// The props a custom component's reads name: each resource a resource, and each field one of its fields
// A read's shape is known before any record is read, so its resource, sort, limit, all and field props hold no `{{path}}`
const slotProblems = (node: LayoutNode, reads: BlockReads): string[] => {
  const fields = reads.fields === undefined ? [] : Array.isArray(reads.fields) ? reads.fields : [reads.fields]
  const shape = [reads.resource, reads.sort, reads.limit, reads.all, ...fields].filter((prop): prop is string => prop !== undefined)
  return shape.flatMap((prop) => (JSON.stringify(node.props[prop] ?? null).includes('{{') ? [`"${prop}" holds a {{path}}; a read's resource, sort, limit, all and fields are fixed in the layout, and only its filter takes one`] : []))
}

const customReadProblems = (node: LayoutNode, models: Record<string, ResourceModel>): string[] =>
  readsOf(node).flatMap(({ reads }) => {
    const slots = slotProblems(node, reads)
    if (slots.length > 0) return slots
    const resource = node.props[reads.resource]
    if (resource === undefined) return []
    if (typeof resource !== 'string' || !models[resource]) return [`"${reads.resource}" names no resource: ${JSON.stringify(resource)}`]
    const model = models[resource]
    const props = reads.fields === undefined ? [] : Array.isArray(reads.fields) ? reads.fields : [reads.fields]
    return props.flatMap((prop) => {
      const value = node.props[prop]
      const names = typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
      return names.flatMap((name) => (typeof name === 'string' && Object.hasOwn(model.fields, name) ? [] : [`"${prop}" names no field of ${resource}: ${JSON.stringify(name)}`]))
    })
  })

// A custom component's `resource` names a resource, and its field references fields of that or the record around it.
const customProblems = (node: LayoutNode, scope: Scope, input: PageCheckInput): string[] => {
  const { models } = input
  const declared = customReadProblems(node, models)
  if (declared.length > 0) return declared
  if (isFrameNode(node)) {
    const problems = frameTreeProblems(node, scope, input)
    if (problems.length > 0) return problems
  }
  const own = text(node.props.resource)
  if (own !== undefined && !models[own]) return [`unknown resource "${own}"`]
  const resource = elementResource(node, scope)
  return fieldRefsIn(dataProps(node)).flatMap((path) => {
    if (resource === undefined) return [`field reference "${path}" needs a record around it, or a "resource" prop`]
    const resolved = resolveFieldPath(models, resource, path)
    return resolved.ok ? [] : [resolved.message]
  })
}

export type Findings = { problems: string[]; warnings: string[] }

/**
 * Everything a tree names that the models do not have, and what keeps its reads from being planned, inside the page's
 * own record of resource `root` on a record page; and the warnings of bare names a nearer record shadows.
 */
export const treeFindings = (tree: LayoutNode, input: PageCheckInput & { root?: string; data?: readonly string[]; item?: boolean }): Findings => {
  const problems: string[] = []
  const warnings: string[] = []
  const params = pageParams(tree)
  const inputs = pageInputs(tree)
  const chosen = chosenParams(tree)
  const scope = treeScope(tree, input.root, input.data, input.item)
  walkTree(tree, (node, { path, scope }) => {
    const warn = (warning: string) => warnings.push(`${path}: ${warning}`)
    const found = node.custom ? customProblems(node, scope, input) : nodeProblems(node, scope, { ...input, params, inputs, chosen, warn })
    // Text, a block's or a custom component's, is filled from the records around it alike
    const texts = textChildFindings(node, scope, { models: input.models, params })
    for (const problem of [...found, ...texts.problems]) problems.push(`${path}: ${problem}`)
    texts.warnings.forEach(warn)
  }, { path: label(tree), scope })
  // The plan reads a tree the checks above accept
  if (problems.length === 0) {
    const planned = compileReadPlan(tree, { models: input.models, ...(input.root !== undefined && { root: input.root }), ...(input.data && { data: input.data }), ...(input.item && { item: true }) })
    problems.push(...planned.problems)
    warnings.push(...planned.warnings)
  }
  return { problems, warnings }
}

/**
 * Everything a page names that the models do not have: resources, fields, filters, sorts, actions, conditions and
 * placeholders, and what keeps its reads from being planned; and the warnings of bare names a nearer record shadows.
 */
export const pageFindings = (page: PageModel, input: PageCheckInput): Findings => treeFindings(page.tree, input)

/** The problems of a page, as `pageFindings` gives them. */
export const pageProblems = (page: PageModel, input: PageCheckInput): string[] => pageFindings(page, input).problems

/**
 * Throws one error listing every problem of every page, including names that collide with each other or a resource,
 * and with `strict` every shadowed name too. Returns the warnings of shadowed names otherwise.
 */
export const checkPages = (pages: PageModel[], input: PageCheckInput): string[] => {
  const problems: string[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  const named = { ...input, pages: input.pages ?? new Set(pages.map((page) => page.name)) }
  for (const page of pages) {
    if (seen.has(page.name)) problems.push(`Page "${page.name}" is defined twice`)
    if (input.models[page.name]) problems.push(`Page "${page.name}" has the name of a resource; both would be at /${page.name}`)
    seen.add(page.name)
    const found = pageFindings(page, named)
    for (const problem of found.problems) problems.push(`Page "${page.name}": ${problem}`)
    for (const warning of found.warnings) (input.strict ? problems : warnings).push(`Page "${page.name}": ${warning}`)
  }
  if (problems.length > 0) throw new Error(`The pages do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}
