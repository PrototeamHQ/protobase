import type { ScreenWords } from '@protobase/layout'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'

/** The texts `page_text` adds to a screen's own, and its refusals, in the reader's language. */
export const pageTextText = messages('assistant/page-text')

/** The words a screen's built-in blocks read with, in the reader's language. */
export const pageTextWords = (locale: Locale): ScreenWords => {
  const text = pageTextText(locale)
  return {
    search: text('search'),
    sortedBy: text('sortedBy'),
    noRecords: text('noRecords'),
    firstOf: (shown, total) => text('firstOf', { shown, total }),
    nothingHere: text('nothingHere'),
    noChanges: text('noChanges'),
    noComments: text('noComments'),
    summary: text('summary'),
    actions: text('actions'),
  }
}
