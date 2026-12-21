import { defaultListPage, defaultRecordPage, renderText, type LayoutNode, type Translations } from '@protobase/layout'
import { readAppPath } from '@protobase/schema'
import { textsLanguage } from '../../meta-texts'
import { notFound } from '../../problem'
import { readerOf } from '../../reader-values'
import type { SessionFact } from '../../shell/session-facts'
import { defineTool } from '../tools'
import { listScreen } from './list-screen'
import { pageTextText, pageTextWords } from './page-text-messages'
import { recordScreen } from './record-screen'

const readOnly = { readOnlyHint: true, openWorldHint: false }

/**
 * Reads a list page or a record page as Markdown, drawn from the tree the caller's /meta serves for it with the
 * records they may read: the screen a person sees at that address. Its `<Trans>` elements read the app's `translations`
 * in the caller's language, and its conditions on the reader the caller's session, with the app's `sessionFacts`.
 */
export const pageTextTool = (translations?: Translations, sessionFacts?: Readonly<Record<string, SessionFact>>) =>
  defineTool({
    name: 'page_text',
    description:
      'Reads one screen of the app as Markdown, as a person sees it at its address. A list page, such as /tickets or /tickets?filter=state%3D%22open%22, reads as its title, help, filter and sort, and its first records as a table with how many there are. A record page, such as /tickets/7, reads as its title, its sections\' fields, its related records\' first rows, its comments and its actions, as it is now. Pass the address as { "path": "/tickets/7" }.',
    parameters: { type: 'object', properties: { path: { type: 'string', description: 'The screen\'s address below the app, such as /tickets or /tickets/7.' } }, required: ['path'] },
    annotations: readOnly,
    run: async (args, context) => {
      const text = pageTextText(context.locale ?? 'en')
      const address = typeof args.path === 'string' ? readAppPath(args.path, new Set()) : undefined
      if (address?.kind !== 'list' && address?.kind !== 'record') return text('notAScreen')
      // Its related records and comments are read as they are now, so an earlier version is refused, not read as current
      if (address.kind === 'record' && address.version !== undefined) return text('noVersion', { version: address.version })
      const { models, views } = await context.resources()
      const model = models.find((entry) => entry.name === address.resource)
      if (!model) throw notFound(text('noResource', { resource: address.resource }))
      const language = textsLanguage(translations, [context.locale ?? 'en'])
      const texts = translations && language ? { texts: { locale: language, messages: translations.languages[language] ?? {} } } : {}
      // Its own words, and the numbers and dates of fields without locales of their own, in the caller's language
      const words = pageTextWords(context.locale ?? 'en')
      const locale = context.locale ?? 'en'
      const reader = readerOf(context.session, sessionFacts)
      const view = views.find((entry) => entry.resource === model.name)
      if (address.kind === 'list') {
        const list = await listScreen(context, model, view, address)
        return renderText((view?.listPage as LayoutNode | undefined) ?? defaultListPage(), { screen: { list, words }, reader, locale, ...texts })
      }
      const { screen, record, labels } = await recordScreen(context, models, views, model, view, String(address.key))
      return renderText((view?.recordPage as LayoutNode | undefined) ?? defaultRecordPage(), { screen: { record: screen, words }, record, fields: labels, reader, locale, ...texts })
    },
  })
