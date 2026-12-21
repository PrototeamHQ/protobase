import type { ResourceModel, ViewModel } from '@protobase/schema'
import { templatePlaceholders } from '@protobase/schema/internal'
import { treeFindings, type Findings, type PageCheckInput } from './check-page'
import { structureProblems } from './check-structure'
import { fieldControlProblem, isCreatePageTree } from './create-page'
import { isCreatable, type CreateSectionTitles } from './create-sections'
import { defaultCreatePage } from './default-create-page'
import { createFormNames, treeScope } from './form-inputs'
import { askedTogether } from './form-branches'
import { conditionFindings } from './check-condition'
import type { LayoutNode, LayoutValue } from './node'
import { resolveScopePath } from './scope-lookup'
import { pruneTree, type CallerAccess } from './prune-page'
import { label, mapTree, walkTree, type Scope } from './walk'

// A view's create page (`view.createPage(<CreatePage>...</CreatePage>)`) is checked against its resource as the server
// starts, and served to each caller in `/meta` with what they may create: an empty `<CreatePage />`, or a view without a
// tree of its own, gets the default form of the caller's own fields.

// The most records one form makes at once, well within the writes one batch takes by default
const mostAtOnce = 100

const twice = (names: string[]) => [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]

/**
 * Problems of a create page's tree that need no models: a `CreatePage` root, the blocks a create form takes, its steps,
 * and each field asked once and each answer named once.
 */
// A page that keeps its answers keeps a named Details' state in the address beside them, so each needs a name of its own
const keptNameProblems = (tree: LayoutNode, answers: readonly string[]) => {
  if (tree.props.keepAnswers !== true) return []
  const details: string[] = []
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'Details' && typeof node.props.name === 'string') details.push(node.props.name)
  })
  return details.filter((name) => answers.includes(name)).map((name) => `<Details name="${name}"> takes the name of an answer the address keeps; name it apart`)
}

export const createPageProblems = (tree: LayoutNode): string[] => {
  if (!isCreatePageTree(tree)) return [`the root element is <${tree.type}>, it must be <CreatePage>`]
  const { inputs, data, counts } = createFormNames(tree)
  return [
    ...structureProblems(tree, treeScope(tree), { create: true }),
    ...askedTogether(tree, (node) => (node.type === 'FieldInput' && typeof node.props.source === 'string' ? node.props.source : undefined)).map((name) => `two <FieldInput>s ask for "${name}" where both can show; @form.${name} reads one, so ask for it once, or in different branches of a <Show> or <Switch>`),
    ...twice(data).map((name) => `two inputs or reads are named "${name}"; @data.${name} reads one`),
    ...(counts.length > 1 ? ['a form holds one <CreateCount>, which says how many records it makes'] : []),
    ...counts.filter((name) => inputs.includes(name)).map((name) => `<CreateCount name="${name}"> takes the name of a <FieldInput>'s field; @form.${name} reads one`),
    ...keptNameProblems(tree, [...inputs, ...counts]),
    ...createdProblems(tree),
    ...pageFormFileProblems(tree),
  ]
}

// A FileInput's props for a page's Form alone, which a create page draws no differently with
const pageFormFileProps = ['failure', 'keepsPreview', 'readingText']
const pageFormFileProblems = (tree: LayoutNode) => {
  const problems: string[] = []
  walkTree(tree, (node, { path }) => {
    if (node.custom || node.type !== 'FileInput') return
    for (const name of pageFormFileProps) if (node.props[name] !== undefined) problems.push(`${path}: ${name} is for a <FileInput> in a page's <Form>, which a create page does not draw by; leave it out`)
  }, { path: label(tree), scope: treeScope(tree) })
  return problems
}

// What the page shows once its records are made is one part of the form, directly in its root, which it replaces
const createdProblems = (tree: LayoutNode) => {
  const problems: string[] = []
  let found = 0
  walkTree(tree, (node, { path }) => {
    if (node.custom || node.type !== 'Created') return
    found += 1
    if (!tree.children.includes(node)) problems.push(`${path}: <Created> sits directly in <CreatePage>, as the page it shows once the records are made`)
  }, { path: label(tree), scope: treeScope(tree) })
  return found > 1 ? [...problems, 'a form holds one <Created>, which shows once the records are made'] : problems
}

// How many records a form makes, and which fields carry their number, as its resource takes them
const countProblems = (node: LayoutNode, path: string, model: ResourceModel, asked: readonly string[], most: number) => {
  const { name, max, numbered = [] } = node.props as { name: string; max: number; numbered?: string[] }
  const problems: string[] = []
  if (Object.hasOwn(model.fields, name)) problems.push(`${path}: "${name}" is a field of ${model.name}; name how many apart from the fields`)
  if (max < 2 || max > most) problems.push(`${path}: max is from 2 to ${most}, the most one form makes at once`)
  for (const field of numbered) {
    if (!asked.includes(field)) problems.push(`${path}: numbered names "${field}", which no <FieldInput> asks for`)
    else if (model.fields[field]?.type !== 'text') problems.push(`${path}: numbered names "${field}", which is no text field to end in a number`)
  }
  return problems
}

// Every text of a prop's value, inside its lists and objects too
const strings = (value: LayoutValue | undefined): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

/**
 * Everything the create page of `view` names that its resource does not have: a `FieldInput` of a field a new record
 * cannot take, and what any tree names, functions and conditions over `@form` included.
 */
export const createPageFindings = (tree: LayoutNode, view: ViewModel, input: PageCheckInput): Findings => {
  const model = input.models[view.resource]
  if (!model) return { problems: [`unknown resource "${view.resource}"`], warnings: [] }
  const problems: string[] = []
  const asked = createFormNames(tree).inputs
  walkTree(tree, (node, { path, scope }) => {
    if (!node.custom && node.type === 'CreateCount') problems.push(...countProblems(node, path, model, asked, mostAtOnce))
    if (!node.custom && node.type === 'Created' && typeof node.props.when === 'string') problems.push(...conditionFindings(node.props.when, { models: input.models, scope, params: new Set() }).problems.map((problem) => `${path}: when: ${problem}`))
    // A connection's mark goes into the address beside the fields' values, so it cannot share a field's name
    if (!node.custom && node.type === 'Connect' && Object.hasOwn(model.fields, String(node.props.name))) problems.push(`${path}: "${node.props.name}" is a field of ${model.name}; name the connection apart from the fields, as its mark goes into the address beside theirs`)
    if (node.custom || node.type !== 'FieldInput') return
    const name = String(node.props.source)
    const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
    if (!field) problems.push(`${path}: "${name}" is no field of ${model.name}`)
    else if (!isCreatable(model, field, view.fields[name])) problems.push(`${path}: a new ${model.name} record takes no "${name}": it is read-only, its tenant, left off the create form, or JSON without a field type`)
    const control = fieldControlProblem(node.props.control, field?.type)
    if (control) problems.push(`${path}: ${control}`)
    for (const cleared of Array.isArray(node.props.clears) ? node.props.clears.map(String) : []) {
      if (!asked.includes(cleared)) problems.push(`${path}: clears "${cleared}", which no <FieldInput> asks for`)
      else if (cleared === name) problems.push(`${path}: clears its own field, which the person just gave`)
    }
    if (node.props.regenerate !== undefined && tree.props.defaults === undefined) problems.push(`${path}: regenerate asks the form's defaults for a new value; name the function that makes it with the CreatePage's defaults`)
    if (node.props.plain === true && field && field.type !== 'text') problems.push(`${path}: plain types a text, and this field is ${field.type}`)
    if (typeof node.props.disabled === 'string') problems.push(...conditionFindings(node.props.disabled, { models: input.models, scope, params: new Set() }).problems.map((problem) => `${path}: disabled: ${problem}`))
    // A field required only while a condition over the form holds, such as an end date only for a fixed term
    if (typeof node.props.required === 'string') problems.push(...conditionFindings(node.props.required, { models: input.models, scope, params: new Set() }).problems.map((problem) => `${path}: required: ${problem}`))
  }, { path: label(tree), scope: treeScope(tree) })
  // The query the starting values are read with is filled from the form's answers: those of the default form's fields
  // when the tree holds none of its own and draws that form
  const written = treeScope(tree)
  const defaultInputs = new Set(Object.entries(model.fields).flatMap(([name, field]) => (isCreatable(model, field, view.fields[name]) ? [name] : [])))
  const formScope = drawsDefaultForm(tree) && written.form ? { ...written, form: { ...written.form, inputs: defaultInputs } } : written
  for (const text of strings(tree.props.defaultsQuery)) {
    for (const path of templatePlaceholders(text)) {
      const resolved = resolveScopePath(path, { models: input.models, scope: formScope, params: new Set(), mode: 'stored' })
      if (!resolved.ok) problems.push(`${label(tree)}: defaultsQuery: ${resolved.message}`)
    }
  }
  const found = treeFindings(tree, input)
  return { problems: [...problems, ...found.problems], warnings: found.warnings }
}

/** Whether a create page draws the default form: it holds nothing but text, or nothing at all. */
export const drawsDefaultForm = (tree: LayoutNode) => tree.children.every((child) => typeof child === 'string' && child.trim() === '')

/**
 * The create page of `view` as one caller sees it, in `/meta`: the view's tree, or the default form, an empty
 * `<CreatePage />` keeping its props, built from `model`, the caller's own view of the resource, and named in their
 * language by `titles`. A `FieldInput` of a field they cannot create is left out, and so is what reads its value, as are
 * functions they cannot call. `undefined` when they cannot create the resource's records at all, or for a form that
 * posts to a function, cannot call it.
 */
export const servedCreatePage = (tree: LayoutNode | undefined, view: ViewModel, access: CallerAccess, titles: CreateSectionTitles): LayoutNode | undefined => {
  const model = access.models[view.resource]
  const written = tree ?? { type: 'CreatePage', props: {}, children: [] }
  // A form that posts to a function needs the caller to call it, which pruning checks, not to create the records
  if (!model || (written.props.call === undefined && !access.permissions[view.resource]?.create)) return
  if (drawsDefaultForm(written)) return pruneTree(defaultCreatePage(model, view, titles, written.props), access)?.tree
  // What the caller cannot create goes first, so a condition or slot that reads it no longer finds it and goes too
  const creatable = mapTree(written, (node) => (!node.custom && node.type === 'FieldInput' && !isCreatableBy(model, view, String(node.props.source)) ? null : node), { path: label(written), scope: treeScope(written) })
  return creatable ? pruneTree(namingItsInputs(creatable, access), access)?.tree : undefined
}

// The page with nothing of its own naming an input it no longer has: the names among what a field clears and a count
// numbers, the condition that holds or requires a field, and what it shows once made, when it reads one
const namingItsInputs = (tree: LayoutNode, { models }: CallerAccess): LayoutNode => {
  const { inputs } = createFormNames(tree)
  const kept = (value: LayoutValue | undefined) => (value as string[]).filter((name) => inputs.includes(name))
  const named = (node: LayoutNode, scope: Scope): LayoutNode | null => {
    if (node.custom) return node
    const unread = (prop: string) => typeof node.props[prop] === 'string' && conditionFindings(node.props[prop], { models, scope, params: new Set() }).problems.length > 0
    if (node.type === 'Created') return unread('when') ? null : node
    if (node.type === 'CreateCount' && Array.isArray(node.props.numbered)) return { ...node, props: { ...node.props, numbered: kept(node.props.numbered) } }
    if (node.type !== 'FieldInput') return node
    const props = Object.fromEntries(Object.entries(node.props).filter(([prop]) => !((prop === 'required' || prop === 'disabled') && unread(prop))))
    return { ...node, props: { ...props, ...(Array.isArray(props.clears) && { clears: kept(props.clears) }) } }
  }
  return mapTree(tree, (node, { scope }) => named(node, scope), { path: label(tree), scope: treeScope(tree) }) ?? tree
}

const isCreatableBy = (model: ResourceModel, view: ViewModel, name: string) => Object.hasOwn(model.fields, name) && isCreatable(model, model.fields[name]!, view.fields[name])
