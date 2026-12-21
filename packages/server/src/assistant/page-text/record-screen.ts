import type { RecordScreenText, TableText } from '@protobase/layout'
import { createWhere, isRecordCondition, printFilter, type LayoutItemModel, type RelatedModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { listColumnNames, recordTitle } from '@protobase/schema/internal'
import type { ToolContext } from '../tools'
import { pageTextText } from './page-text-messages'
import { conditionHolds, unlessRefused } from './screen-conditions'
import { defaultOrderBy } from './screen-order'
import { screenColumns, screenLabels } from './screen-labels'

const where = createWhere()

// The items inside an item: a group's and a tab's, and a custom section's fallback, which its text reads in its place
const innerItems = (item: LayoutItemModel): LayoutItemModel[] => {
  if (item.kind === 'group' || item.kind === 'tab') return item.items
  if (item.kind === 'custom') return item.fallback ?? []
  return []
}

const flat = (items: readonly LayoutItemModel[]): LayoutItemModel[] => items.flatMap((item) => [item, ...flat(innerItems(item))])

const and = (...parts: Array<string | undefined>) => parts.filter((part): part is string => Boolean(part)).map((part) => `(${part})`).join(' AND ')

// A tab has no condition: it shows while any of its items does
const whenOf = (item: LayoutItemModel) => (item.kind === 'tab' ? undefined : item.when)

// The items the read view shows: one shown only on the form goes, one whose condition on the record does not hold for
// the record read goes, and a group, tab or fallback keeps those of its items that show
const shownItems = async (context: ToolContext, models: readonly ResourceModel[], model: ResourceModel, record: Record<string, unknown>, items: LayoutItemModel[]) => {
  const conditional = flat(items).filter((item) => isRecordCondition(whenOf(item)))
  const held = new Map(await Promise.all(conditional.map(async (item) => [item, await conditionHolds(context, models, model, record, whenOf(item)!)] as const)))
  const shows = (item: LayoutItemModel) => {
    const when = whenOf(item)
    return isRecordCondition(when) ? held.get(item) === true : when !== 'editing'
  }
  const keep = (list: LayoutItemModel[]): LayoutItemModel[] =>
    list.flatMap((item): LayoutItemModel[] => {
      if (!shows(item)) return []
      if (item.kind === 'custom') return [{ ...item, ...(item.fallback && { fallback: keep(item.fallback) }) } as LayoutItemModel]
      if (item.kind !== 'group' && item.kind !== 'tab') return [item]
      const inner = keep(item.items)
      return inner.length > 0 ? [{ ...item, items: inner } as LayoutItemModel] : []
    })
  return keep(items)
}

// A view without a layout shows one section of the fields the caller reads, then its history and comments
const itemsOf = (model: ResourceModel, view: ViewModel | undefined, text: ReturnType<typeof pageTextText>): LayoutItemModel[] => {
  if (view && view.layout.length > 0) return view.layout
  const fields = Object.values(model.fields).filter((field) => field.name !== model.tenant && !model.primaryKey.includes(field.name) && !field.writeOnly)
  return [
    { kind: 'section', title: text('details'), fields: fields.map((field) => field.name) },
    ...(model.history ? [{ kind: 'history' as const, title: text('history') }] : []),
    ...(model.comments ? [{ kind: 'comments' as const, title: text('comments') }] : []),
  ]
}

/**
 * A record page's state as its text reads it: the record, the first records of each related item that points at its
 * key, each one read, all at once, and its comments' first page, as the caller reads them.
 */
export const recordScreen = async (context: ToolContext, models: readonly ResourceModel[], views: readonly ViewModel[], model: ResourceModel, view: ViewModel | undefined, key: string) => {
  const { record } = await context.records.get(model.name, key)
  const keyValue = record[model.primaryKey[0]!] as string | number
  const items = await shownItems(context, models, model, record, itemsOf(model, view, pageTextText(context.locale ?? 'en')))
  // A related item through a join resource, or matching another field of the record, reads as its heading
  const listed = flat(items).filter((item): item is RelatedModel => item.kind === 'related' && item.from === undefined && item.through === undefined && models.some((entry) => entry.name === item.resource))
  // A related list the caller may not read reads as its heading, the rest of the page still read
  const tables = new Map<RelatedModel, TableText>(
    (await Promise.all(
      listed.map(async (item) => {
        const target = models.find((entry) => entry.name === item.resource)!
        const targetView = views.find((entry) => entry.resource === target.name)
        const columns = (item.columns ?? listColumnNames(target, targetView).filter((name) => name !== item.field)).filter((name) => Object.hasOwn(target.fields, name))
        // A related item without its own sort reads in its resource's list order, as the page shows it
        const orderBy = item.sort ?? defaultOrderBy(target, targetView)
        const page = await unlessRefused(context.records.list(target.name, { filter: and(printFilter(where.eq(item.field, keyValue)), item.filter), ...(orderBy && { order_by: orderBy }), page_size: item.limit ?? 10, fields: columns }))
        return page ? [[item, { columns: screenColumns(columns, screenLabels(target, targetView)), rows: page.items }] as const] : []
      }),
    )).flat(),
  )
  const commented = flat(items).some((item) => item.kind === 'comments') && context.comments
  const read = commented ? await unlessRefused(context.comments!.list(model.name, key, { page_size: 20 })) : undefined
  const comments = read ? read.items.reverse().map((comment) => `${comment.author.name ?? comment.author.id}, ${comment.created_at}: ${comment.text.replace(/\s*\n\s*/g, ' ')}`) : undefined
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
