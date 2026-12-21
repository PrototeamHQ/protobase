import { createPageFindings, createPageProblems, servedCreatePage, type CallerAccess, type CreateSectionTitles, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { BlockElementModel, ResourceModel, ViewModel } from '@protobase/schema'
import { metaModel } from './meta-model'
import { writableFields, type RequestAccess } from './request-access'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'

// A view's create form (`view.createPage(<CreatePage>...</CreatePage>)`) is checked against its resource as the server
// starts. In /meta each caller gets it with what they may create, and a view without one, or an empty `<CreatePage />`,
// the default form of the fields they may set, named in their language. A view whose create address opens a page of
// the app's own (`.create({ page })`) has none.

/** Throws one error listing every problem of the views' create pages; returns the warnings of shadowed names, which `strict` makes problems. */
export const checkCreatePages = (views: readonly ViewModel[], input: PageCheckInput): string[] => {
  const problems: string[] = []
  const warnings: string[] = []
  for (const view of views) {
    if (!view.createPage) continue
    const tree = view.createPage as LayoutNode
    const at = `View "${view.resource}" createPage`
    const structure = createPageProblems(tree)
    if (structure.length > 0) {
      problems.push(...structure.map((problem) => `${at}: ${problem}`))
      continue
    }
    const found = createPageFindings(tree, view, input)
    problems.push(...found.problems.map((problem) => `${at}: ${problem}`))
    for (const warning of found.warnings) (input.strict ? problems : warnings).push(`${at}: ${warning}`)
  }
  if (problems.length > 0) throw new Error(`The create pages do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return warnings
}

/**
 * The resource as a caller's create form takes it: the fields `/meta` gives them, write-only ones included, each
 * read-only unless they may set it on a new record.
 */
export const createModel = (access: RequestAccess): ResourceModel => {
  const model = metaModel(access)
  const creatable = new Set(writableFields(access, 'create'))
  return { ...model, fields: Object.fromEntries(Object.entries(model.fields).map(([name, field]) => [name, { ...field, readOnly: !creatable.has(name) }])) }
}

/**
 * The view with the create form one caller gets, from `models`, their create models by resource (`createModel`); none
 * when they may not create its records, or when its create address opens a page of the app's own.
 */
export const withCreatePage = (view: ViewModel, access: CallerAccess, models: Readonly<Record<string, ResourceModel>>, titles: CreateSectionTitles, slots: SlotModels): ViewModel => {
  const { createPage, ...rest } = view
  if (view.create) return rest
  const served = servedCreatePage(createPage as LayoutNode | undefined, view, { ...access, models: { ...access.models, ...models } }, titles)
  if (!served) return rest
  // As every served tree, with no slot of a field the caller may not read, nor of an answer they may not give
  const form = { all: new Set(Object.keys(slots.all[view.resource]?.fields ?? {})), given: new Set(Object.keys(models[view.resource]?.fields ?? {})) }
  return { ...rest, createPage: withoutHiddenSlots(served, view.resource, { ...slots, form }) as BlockElementModel }
}
