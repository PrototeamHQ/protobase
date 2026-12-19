import { defaultListPage, defaultRecordPage, renderText, type LayoutNode } from '@protobase/layout'
import { readAppPath } from '@protobase/schema'
import { notFound } from '../../problem'
import { defineTool } from '../tools'
import { listScreen } from './list-screen'
import { recordScreen } from './record-screen'

const readOnly = { readOnlyHint: true, openWorldHint: false }

/**
 * Reads a list page or a record page as Markdown, drawn from the tree the caller's /meta serves for it with the
 * records they may read: the screen a person sees at that address.
 */
export const pageTextTool = () =>
  defineTool({
    name: 'page_text',
    description:
      'Reads one screen of the app as Markdown, as a person sees it at its address. A list page, such as /tickets or /tickets?filter=state%3D%22open%22, reads as its title, help, filter and sort, and its first records as a table with how many there are. A record page, such as /tickets/7, reads as its title, its sections\' fields, its related records\' first rows, its comments, its actions and its timestamps. Pass the address as { "path": "/tickets/7" }.',
    parameters: { type: 'object', properties: { path: { type: 'string', description: 'The screen\'s address below the app, such as /tickets or /tickets/7.' } }, required: ['path'] },
    annotations: readOnly,
    run: async (args, context) => {
      const address = typeof args.path === 'string' ? readAppPath(args.path, new Set()) : undefined
      if (address?.kind !== 'list' && address?.kind !== 'record') return 'Pass the address of a list page, such as { "path": "/tickets" }, or of a record page, such as { "path": "/tickets/7" }.'
      const { models, views } = await context.resources()
      const model = models.find((entry) => entry.name === address.resource)
      if (!model) throw notFound(`There is no resource "${address.resource}" you may read`)
      const view = views.find((entry) => entry.resource === model.name)
      if (address.kind === 'list') {
        const list = await listScreen(context, model, view, address)
        return renderText((view?.listPage as LayoutNode | undefined) ?? defaultListPage(), { screen: { list } })
      }
      const { screen, record, labels } = await recordScreen(context, models, views, model, view, String(address.key))
      return renderText((view?.recordPage as LayoutNode | undefined) ?? defaultRecordPage(), { screen: { record: screen }, record, fields: labels })
    },
  })
