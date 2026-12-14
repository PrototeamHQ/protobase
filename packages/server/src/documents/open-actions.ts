import type { DocumentModel } from '@protobase/layout'
import type { ActionModel, ResourceModel, ViewModel } from '@protobase/schema'

// A view's `a.open(..., { document })` as the app draws it: a link to the record's own address with `?document=<name>`,
// so every place that draws a link action draws it as one, a real `<a href>`.

const openLink = (view: ViewModel, action: ActionModel, document: string, models: Record<string, ResourceModel>, documents: readonly DocumentModel[]): ActionModel => {
  const at = `View "${view.resource}", action "${action.name}"`
  if (!documents.some((each) => each.resource === view.resource && each.name === document)) throw new Error(`${at}: ${view.resource} has no document "${document}"; export document('${document}', <Document resource="${view.resource}">...</Document>) from the config`)
  const key = models[view.resource]?.primaryKey ?? []
  if (key.length !== 1) throw new Error(`${at}: opening a document needs a resource whose key is one field, and ${view.resource}'s is not`)
  return { ...action, run: { kind: 'link', to: { kind: 'record', resource: view.resource, key: `{{${key[0]}}}`, document } } }
}

/** The views with each of their open actions made a link to the record's document; throws on a document the resource lacks. */
export const withOpenLinks = (views: readonly ViewModel[], models: Record<string, ResourceModel>, documents: readonly DocumentModel[]): ViewModel[] =>
  views.map((view) => {
    if (!view.actions.some((action) => action.run?.kind === 'open')) return view
    return { ...view, actions: view.actions.map((action) => (action.run?.kind === 'open' ? openLink(view, action, action.run.document, models, documents) : action)) }
  })
