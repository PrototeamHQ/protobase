import { flowStepProblems, pruneDialog, resolveFieldPath, type DialogModel } from '@protobase/layout'
import type { ActionModel, FieldModel, GroupItemModel, LayoutItemModel, ResourceModel, TabItemModel, ViewModel } from '@protobase/schema'
import { addressErrors, followableRowButton } from '@protobase/schema/internal'
import type { AppTexts, Meta, ResourcePermissions, SourceRef } from './types'

/**
 * What the app draws of a source: the resources it lists that the user may see there, their views and what the user may
 * do, the dialogs their flows open, their records' documents, and the source's texts, which those dialogs read.
 */
export type SourceMeta = { resources: ResourceModel[]; views: ViewModel[]; permissions: Record<string, ResourcePermissions>; dialogs: DialogModel[]; documents?: Meta['documents']; texts?: AppTexts }

// A relation to a resource the app does not draw from the source shows its key: the app has no such resource, or one of
// its own by that name, which is another resource.
const withinSource = (model: ResourceModel, drawn: Record<string, ResourceModel>): ResourceModel => ({
  ...model,
  fields: Object.fromEntries(
    Object.entries(model.fields).map(([name, field]): [string, FieldModel] => {
      if (!field.relation || Object.hasOwn(drawn, field.relation.resource)) return [name, field]
      const { relation: _outside, ...plain } = field
      return [name, plain]
    }),
  ),
})

// Related records of a resource the app does not draw go, and so do columns that go through a relation out of the source
// and a row button's choices that lead out of it.
const keptLayoutItem = (item: LayoutItemModel, models: Record<string, ResourceModel>): LayoutItemModel[] => {
  if (item.kind === 'group') {
    const items = item.items.flatMap((inner) => keptLayoutItem(inner, models)) as GroupItemModel[]
    return items.length > 0 ? [{ ...item, items }] : []
  }
  if (item.kind === 'tab') {
    const items = item.items.flatMap((inner) => keptLayoutItem(inner, models)) as TabItemModel[]
    return items.length > 0 ? [{ ...item, items }] : []
  }
  if (item.kind !== 'related') return [item]
  if (!Object.hasOwn(models, item.resource) || (item.through && !Object.hasOwn(models, item.through.resource))) return []
  const { columns, button, ...rest } = item
  const kept = columns?.filter((column) => resolveFieldPath(models, item.resource, column).ok)
  const narrowed = kept && kept.length > 0 ? { ...rest, columns: kept } : rest
  const followable = button === undefined ? undefined : followableRowButton(button, models[item.resource]!, { models, pages: new Set() })
  return [followable === undefined ? narrowed : { ...narrowed, button: followable }]
}

// A link to an address in the app goes when it leads out of the source: to a page, or to a resource the app does not draw.
const keptAction = (action: ActionModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  action.run?.kind !== 'link' || !('to' in action.run) || addressErrors(action.run.to, { models, pages: new Set(), source: model }).length === 0

const withinSourceView = (view: ViewModel, models: Record<string, ResourceModel>): ViewModel => ({
  ...view,
  layout: view.layout.flatMap((item) => keptLayoutItem(item, models)),
  actions: view.actions.filter((action) => keptAction(action, models[view.resource]!, models)),
})

// A dialog's reads of a resource the app does not draw from the source go, as related records of one do, since the app
// would read the resource of that name it has itself; its links stay, which the app draws as leading out of the source.
// The source served the dialog to the user already, so what is left is planned again with the source's own permissions.
const withinSourceDialogs = (dialogs: readonly DialogModel[], views: readonly ViewModel[], models: Record<string, ResourceModel>, permissions: Record<string, ResourcePermissions>) => {
  const actions = (resource: string) => new Set(views.find((view) => view.resource === resource)?.actions.flatMap((action) => (action.run?.kind === 'flow' ? [] : [action.name])) ?? [])
  const access = { models, permissions, actions, functions: () => true, anyLinks: true }
  return dialogs.flatMap((dialog) => {
    const { resource } = dialog
    if (resource === undefined || !Object.hasOwn(models, resource)) return []
    return pruneDialog(dialog, resource, access) ?? []
  })
}

// A flow goes when its dialog went, or its call reads an input or function read that went with what led out of the source
const withinSourceFlows = (view: ViewModel, model: ResourceModel, dialogs: readonly DialogModel[]): ViewModel => ({
  ...view,
  actions: view.actions.filter(({ run }) => run?.kind !== 'flow' || flowStepProblems(run.steps, model, dialogs.filter((dialog) => dialog.resource === view.resource), () => true).length === 0),
})

// The dialogs a kept flow opens on the resource it is drawn with
const openedDialogs = (dialogs: readonly DialogModel[], views: readonly ViewModel[]) =>
  dialogs.filter((dialog) => views.some((view) => view.resource === dialog.resource && view.actions.some(({ run }) => run?.kind === 'flow' && run.steps.some((step) => 'dialog' in step && step.dialog === dialog.name))))

/**
 * The part of a source's `/meta` the app draws: the resources `source` lists, of those the source names to the user,
 * with their views and permissions. Nothing in them leads out of the source: a relation to a resource the app does not
 * draw from it shows its key, and related records of one, columns through one and links to one or to a page go. The
 * dialogs the views' flows open come along, with the source's texts, so a flow runs on the source as it does there; what
 * a dialog reads of a resource the app does not draw from it goes, and so does a flow that needs what went with it.
 */
export const sourceMeta = (meta: Meta, source: SourceRef): SourceMeta => {
  const listed = meta.resources.filter((model) => source.resources.includes(model.name))
  const models: Record<string, ResourceModel> = Object.fromEntries(listed.map((model) => [model.name, model]))
  const resources = listed.map((model) => withinSource(model, models))
  const scoped = Object.fromEntries(resources.map((model) => [model.name, model]))
  const drawnViews = meta.views.filter((view) => Object.hasOwn(scoped, view.resource)).map((view) => withinSourceView(view, scoped))
  const permissions = Object.fromEntries(listed.flatMap((model) => (meta.permissions?.[model.name] ? [[model.name, meta.permissions[model.name]!]] : [])))
  const documents = meta.documents && Object.fromEntries(Object.entries(meta.documents).filter(([resource]) => Object.hasOwn(models, resource)))
  const dialogs = withinSourceDialogs(meta.dialogs ?? [], drawnViews, scoped, permissions)
  const views = drawnViews.map((view) => withinSourceFlows(view, scoped[view.resource]!, dialogs))
  return { resources, views, permissions, dialogs: openedDialogs(dialogs, views), ...(documents && { documents }), ...(meta.texts && { texts: meta.texts }) }
}
