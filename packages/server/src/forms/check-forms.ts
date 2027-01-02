import { createFormNames, defaultFormPage, type LayoutNode } from '@protobase/layout'
import { restrictModel, type FormAccess, type FormSource, type FormTemplateModel, type SourcedForm, type ResourceModel, type ViewModel } from '@protobase/schema'
import type { Registry } from '../registry'
import { formFieldProblems, targetFields } from './check-form-fields'
import { visitorTreeProblems, type FormTreeCheck } from './visitor-tree'

/** A form as the server serves it: the fields it asks for, in order, and the tree that lays them out. */
export type ServedForm = {
  template: Pick<FormTemplateModel, 'name' | 'title' | 'thanks' | 'perMinute'> & { access: FormAccess }
  /** Which version of it this is, of a form from a source, where the record it makes, and the organization it is of. */
  sourced?: Pick<SourcedForm, 'version' | 'creates' | 'tenant' | 'about' | 'links' | 'files'> & { reopens: boolean }
  fields: string[]
  /** The target resource, restricted to those fields, or the questions of a form from a source. */
  model: ResourceModel
  /** The target's view, whose names and field hints the form shows. */
  view: ViewModel
  tree: LayoutNode
}

export type CheckFormsInput = {
  registry: Registry
  /** The templates, each layout already the tree of its page (`formPage`). */
  templates: readonly FormTemplateModel[]
  viewOf: (resource: string) => ViewModel
  /** The fields the anonymous role may create on a resource, or `undefined` when it may not create there. */
  anonymousCreates: (resource: string) => readonly string[] | undefined
  check: FormTreeCheck
}

/**
 * Stops startup on a second form source, as both could have a form of one name, which has to mean one form wherever it is
 * opened, sent or listed; and on one about records by a field that is not their key, which would file a form under another.
 */
export const checkSources = (registry: Registry, sources: readonly FormSource[]) => {
  if (sources.length > 1) throw new Error(`An app has one form source, and this one has ${sources.length}, such as forms() beside one of its own: each could have a form of the same name`)
  const problems = sources.flatMap(({ about = {} }) => Object.entries(about).flatMap(([resource, key]) => {
    const primary = registry.find(resource)?.model.primaryKey
    if (!primary) return [`there is no resource "${resource}"`]
    return primary.length === 1 && primary[0] === key ? [] : [`the key of "${resource}" is ${primary.map((part) => `"${part}"`).join(' and ')}, not "${key}"`]
  }))
  if (problems.length > 0) throw new Error(`Forms cannot be about these records:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

/**
 * The form templates by name, each ready to serve. Throws one error listing what stops startup: a name two templates
 * share, a resource that does not exist, fields a visitor cannot fill in, the anonymous role does not create, or that
 * leave out a field the create needs, and a layout a visitor cannot draw.
 */
export const checkForms = ({ registry, templates, viewOf, anonymousCreates, check }: CheckFormsInput) => {
  const forms = new Map<string, ServedForm>()
  const problems: string[] = []
  for (const template of templates) {
    const { name, target } = template
    const report = (found: readonly string[]) => problems.push(...found.map((problem) => `Form template "${name}": ${problem}`))
    if (forms.has(name)) report(['another form template has this name; names are unique across the app'])
    const entry = registry.find(target.resource)
    if (!entry) {
      report([`there is no resource "${target.resource}"`])
      continue
    }
    const layout = template.layout as LayoutNode | undefined
    const granted = anonymousCreates(target.resource)
    const fields = [...new Set(layout ? createFormNames(layout).inputs : targetFields(entry.model, target, granted))]
    if (!granted) {
      report([`the anonymous role must grant creating its fields: { '${target.resource}.create': [${fields.map((field) => `'${field}'`).join(', ')}] }`])
      continue
    }
    const view = viewOf(target.resource)
    const model = restrictModel(entry.model, { readableFields: fields, writableFields: { create: fields, update: [] } })
    report([...formFieldProblems(entry, target, fields, granted), ...(layout ? visitorTreeProblems(layout, view, check) : [])])
    forms.set(name, { template, fields, model, view, tree: layout ?? defaultFormPage(fields) })
  }
  if (problems.length > 0) throw new Error(`The form templates cannot be served:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return forms
}
