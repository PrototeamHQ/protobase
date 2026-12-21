import type { RecordScreenText, TableText } from '@protobase/layout'
import { createWhere, printFilter, type LayoutItemModel, type RelatedModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { listColumnNames, recordTitle } from '@protobase/schema/internal'
import type { ToolContext } from '../tools'
import { screenColumns, screenLabels } from './screen-labels'

const where = createWhere()

const flat = (items: readonly LayoutItemModel[]): LayoutItemModel[] => items.flatMap((item) => (item.kind === 'group' || item.kind === 'tab' ? [item, ...flat(item.items)] : [item]))

// A view without a layout shows one section of the fields the caller reads, then its history and comments
const itemsOf = (model: ResourceModel, view: ViewModel | undefined): LayoutItemModel[] => {
  if (view && view.layout.length > 0) return view.layout
  const fields = Object.values(model.fields).filter((field) => field.name !== model.tenant && !model.primaryKey.includes(field.name) && !field.writeOnly)
  return [{ kind: 'section', title: 'Details', fields: fields.map((field) => field.name) }, ...(model.history ? [{ kind: 'history' as const, title: 'History' }] : []), ...(model.comments ? [{ kind: 'comments' as const, title: 'Comments' }] : [])]
}

const and = (...parts: Array<string | undefined>) => parts.filter((part): part is string => Boolean(part)).map((part) => `(${part})`).join(' AND ')

/**
 * A record page's state as its text reads it: the record, the first records of each related item that points at its
 * key, each one read, all at once, and its comments' first page, as the caller reads them.
 */
export const recordScreen = async (context: ToolContext, models: readonly ResourceModel[], views: readonly ViewModel[], model: ResourceModel, view: ViewModel | undefined, key: string) => {
  const { record } = await context.records.get(model.name, key)
  const items = itemsOf(model, view)
  const keyValue = record[model.primaryKey[0]!] as string | number
  // A related item through a join resource, or matching another field of the record, reads as its heading
  const listed = flat(items).filter((item): item is RelatedModel => item.kind === 'related' && item.from === undefined && item.through === undefined && models.some((entry) => entry.name === item.resource))
  const tables = new Map<RelatedModel, TableText>(
    await Promise.all(
      listed.map(async (item) => {
        const target = models.find((entry) => entry.name === item.resource)!
        const targetView = views.find((entry) => entry.resource === target.name)
        const columns = (item.columns ?? listColumnNames(target, targetView).filter((name) => name !== item.field)).filter((name) => Object.hasOwn(target.fields, name))
        const page = await context.records.list(target.name, { filter: and(printFilter(where.eq(item.field, keyValue)), item.filter), ...(item.sort && { order_by: item.sort }), page_size: item.limit ?? 10, fields: columns })
        return [item, { columns: screenColumns(columns, screenLabels(target, targetView)), rows: page.items }] as const
      }),
    ),
  )
  const commented = flat(items).some((item) => item.kind === 'comments') && context.comments
  const comments = commented ? (await context.comments!.list(model.name, key, { page_size: 20 })).items.reverse().map((comment) => `${comment.author.name ?? comment.author.id}, ${comment.created_at}: ${comment.text.replace(/\s*\n\s*/g, ' ')}`) : undefined
  const labels = screenLabels(model, view)
  const screen: RecordScreenText = {
    title: recordTitle(model, view, record, key),
    items,
    related: (item) => tables.get(item),
    ...(comments && { comments }),
    actions: (view?.actions ?? []).map((action) => action.label ?? action.name),
    // No model declares which fields say when a record was made or changed, so none is guessed from its name; a view
    // that shows them shows them in its sections, which read as text
    timestamps: [],
  }
  return { screen, record, labels }
}
