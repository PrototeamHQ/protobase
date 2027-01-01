import { flowStepProblems } from '@protobase/layout'
import type { ResourceExtension, ResourceModel, ViewModel } from '@protobase/schema'
import { FieldView, layoutItems, ref, viewActions, ViewBuilder, withLookups } from '@protobase/schema/internal'
import { builtInReaders, goErrors, viewProblems } from '@protobase/server/internal/project'

type Parts = Pick<ViewModel, 'fields' | 'actions' | 'layout'>
type Editing = { parts: Parts; columns?: string[]; actionNames: Map<string, string>; titles: Map<string, string> }
export type DeclaredView = { source: { toModel(): ViewModel }; model: ViewModel; label: string }

const readPart = <T>(build: () => T[], part: string, report: (problem: string) => void): T[] => {
  try {
    const value = build()
    if (Array.isArray(value)) return value
    report(`${part} must return an array`)
  } catch (error) {
    report(`${part}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return []
}

const withoutDuplicates = <T>(items: T[], seen: Map<string, string>, nameOf: (item: T) => string | undefined, kind: string, label: string, report: (problem: string) => void) =>
  items.filter((item) => {
    const name = item && nameOf(item)
    if (typeof name !== 'string' || name.trim() === '') {
      report(`${kind} needs a name`)
      return false
    }
    const existing = seen.get(name)
    if (existing !== undefined) {
      report(`${kind} "${name}" is already declared by ${existing}; choose another name`)
      return false
    }
    seen.set(name, label)
    return true
  })

export const extensionViews = (declared: readonly DeclaredView[]) => {
  const defaultViews = new Map<string, DeclaredView[]>()
  for (const view of declared) {
    if (view.model.roles !== undefined) continue
    const entries = defaultViews.get(view.model.resource) ?? []
    entries.push(view)
    defaultViews.set(view.model.resource, entries)
  }
  const editing = new Map<DeclaredView, Editing>()
  const additions: Array<{ target: DeclaredView; original: ResourceModel; parts: Parts; label: string }> = []

  return {
    add(extension: ResourceExtension, original: ResourceModel, label: string, report: (problem: string) => void) {
      const resource = extension.resource
      const matches = defaultViews.get(resource) ?? []
      if (matches.length !== 1) {
        report(matches.length === 0
          ? `unknown default view for "${resource}"; export a view("${resource}") without .forRoles() to place the additions`
          : `more than one default view for "${resource}" (${matches.map((view) => view.label).join(', ')}); keep one`)
        return
      }
      const target = matches[0]!
      const { model } = target
      const state: Editing = editing.get(target) ?? {
        columns: model.list && [...model.list.columns],
        parts: { fields: { ...model.fields }, actions: [...model.actions], layout: [...model.layout] },
        actionNames: new Map(model.actions.map((action) => [action.name, target.label])),
        titles: new Map(layoutItems(model.layout).flatMap((item) =>
          'title' in item && item.title !== undefined ? [[item.title, target.label] as const] : [])),
      }
      editing.set(target, state)
      const actions = readPart(() => extension.actions === undefined ? [] : extension.actions(viewActions), 'actions', report)
      const layout = readPart(() => extension.layout === undefined ? [] : extension.layout(ref), 'layout', report).filter((item) => {
        if (item?.kind === 'section' || (item?.kind === 'related' && !item.lines)) return true
        report('layout additions must be field sections or related lists')
        return false
      })
      if (layout.length && model.record) report(`view of "${resource}" replaces the standard record page, so it cannot take record items`)
      const hints = readPart(() => extension.fieldViews === undefined ? [] : extension.fieldViews((name) => new FieldView(name)), 'fieldViews', report)
      const fields = Object.fromEntries(withoutDuplicates(hints, new Map(), (field) => field.name, 'field hint', label, report).flatMap((field) => {
        if (!field || !Object.hasOwn(extension.fields ?? {}, field.name)) {
          report(`field hint "${field?.name}" must name a field added here`)
          return []
        }
        if (Object.hasOwn(state.parts.fields, field.name)) {
          report(`field hint "${field.name}" is already declared; keep one`)
          return []
        }
        return [[field.name, field.props] as const]
      }))
      if (extension.columnsBefore !== undefined && extension.columns === undefined) report('columnsBefore places the fields of columns; give columns too')
      const added = readPart(() => extension.columns === undefined ? [] : extension.columns(ref), 'columns', report).flatMap((field) => {
        if (field && Object.hasOwn(extension.fields ?? {}, field.name)) return [field.name]
        report(`column "${field?.name}" must name a field added here`)
        return []
      })
      const columns = withoutDuplicates(added, new Map(), (column) => column, 'column', label, report)
      const before = extension.columnsBefore === undefined ? state.columns?.length : state.columns?.indexOf(extension.columnsBefore)
      if (columns.length && !state.columns) report(`view of "${resource}" has no list to add columns to`)
      else if (before === -1) report(`columnsBefore names "${extension.columnsBefore}", which is no column of the list of "${resource}"`)
      else state.columns?.splice(before!, 0, ...columns)
      const parts = {
        fields,
        actions: withoutDuplicates(actions, state.actionNames, (action) => action.name, 'action', label, report),
        layout: withoutDuplicates(layout, state.titles, (item) => item.title, 'record section', label, report),
      }
      state.parts.fields = { ...state.parts.fields, ...fields }
      state.parts.actions.push(...parts.actions)
      state.parts.layout.push(...parts.layout)
      additions.push({ target, original, parts, label })
    },
    build(models: Record<string, ResourceModel>, { pages: pageNames, extraViews, functions, runtimeContributions }: {
      pages: ReadonlySet<string>
      extraViews: readonly ViewModel[]
      functions: ReadonlySet<string>
      runtimeContributions: boolean
    }, report: (label: string, problem: string) => void) {
      const replacements = new Map<unknown, ViewBuilder<{ readonly $fields: unknown }>>()
      for (const [{ source, model }, { parts, columns }] of editing) {
        replacements.set(source, new ViewBuilder({
          ...model,
          ...parts,
          ...(model.list && columns && { list: { ...model.list, columns } }),
          ...(parts.layout.length && model.layout.length === 0 && { defaultLayout: true }),
        }))
      }
      const views = [...extraViews, ...declared.map(({ source, model }) => replacements.get(source)?.state ?? model)]
      for (const [resource, readers] of Object.entries(builtInReaders(views))) {
        const model = models[resource]
        if (model) models[resource] = { ...model, fields: { ...Object.fromEntries(Object.entries(readers).map(([name, reader]) => [name, reader.model])), ...model.fields } }
      }
      const createPages = new Set(views.filter((view) => view.create).map((view) => view.resource))
      const context = { models, views, pageNames, createPages }
      for (const { target, original, parts, label } of additions) {
        const resource = target.model.resource
        const model = models[resource]!
        const view: ViewModel = { resource, filters: [], ...parts }
        const existing = withLookups(original).fields
        // Plugins and user tables can add references when the server builds its registry.
        if (!runtimeContributions) for (const problem of viewProblems(view, model, context)) report(label, problem)
        for (const item of parts.layout) {
          if (item.kind !== 'section') continue
          for (const field of item.fields) {
            if (!Object.hasOwn(model.fields, field)) report(label, `section "${item.title}" names unknown field "${field}"`)
            else if (Object.hasOwn(existing, field)) report(label, `section "${item.title}" names existing field "${field}"; place only contributed fields`)
          }
        }
        for (const { name, run } of parts.actions) {
          if (run?.kind === 'update') {
            for (const field of Object.keys(run.values)) {
              if (!Object.hasOwn(model.fields, field)) report(label, `action "${name}": sets unknown field "${field}"`)
            }
          }
          // The server checks dialogs after it expands every named tree and loads the functions plugins supply.
          if (run?.kind === 'flow' && !runtimeContributions && !run.steps.some((step) => 'dialog' in step)) {
            const problems = [
              ...flowStepProblems(run.steps, model, [], (called) => functions.has(called)),
              ...goErrors(run.steps, { models, pages: pageNames, createPages }),
            ]
            for (const problem of problems) report(label, `action "${name}": ${problem}`)
          }
        }
      }
      return replacements
    },
  }
}
