import { extendResource } from '@protobase/schema'

export { quotePdf } from './pdf'

/** The button that opens the quote's PDF. */
export const openQuotePdf = extendResource('quotes', {
  actions: (a) => [a.open('pdf', { label: 'Open PDF', icon: 'file-text', document: 'pdf' })],
})
