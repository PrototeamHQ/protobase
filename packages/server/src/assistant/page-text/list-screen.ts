import type { ListScreenText } from '@protobase/layout'
import type { AppAddress, ResourceModel, ViewModel } from '@protobase/schema'
import { humanize, viewOfList } from '@protobase/schema/internal'
import { listFields } from '../list-fields'
import type { ToolContext } from '../tools'
import { pageTextText } from './page-text-messages'
import { defaultOrderBy } from './screen-order'
import { screenColumns, screenLabels } from './screen-labels'

/** How many records a list page's text shows: its first page. */
export const listScreenSize = 20

/** A list page's state as its text reads it: the list's first page of records as the caller reads them, in one read. */
export const listScreen = async (context: ToolContext, model: ResourceModel, given: ViewModel | undefined, address: Extract<AppAddress, { kind: 'list' }>): Promise<ListScreenText> => {
  const view = viewOfList(given, address.list) ?? given
  const filter = address.filter ?? view?.list?.filter ?? ''
  const orderBy = address.orderBy ?? defaultOrderBy(model, view)
  const fields = listFields(model, view)
  const page = await context.records.list(model.name, { ...(filter && { filter }), ...(orderBy && { order_by: orderBy }), page_size: listScreenSize, fields, count: 'exact' })
  const labels = screenLabels(model, view)
  return {
    title: view?.names?.plural ?? humanize(model.name),
    ...(view?.help && { help: view.help }),
    filters: filter ? [{ label: pageTextText(context.locale ?? 'en')('filter'), value: filter }] : [],
    ...(orderBy && { sort: orderBy }),
    table: { columns: screenColumns(fields, labels), rows: page.items },
    // Above the exact count's limit only an estimate is known, which reads as no total
    ...(page.total_size !== undefined && { total: page.total_size }),
  }
}
