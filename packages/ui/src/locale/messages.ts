import { createElement, Fragment, type ReactNode } from 'react'
import { formatOf, plainMessages, tags, type Catalogue, type MessageValue, type Namespace } from './texts'

export { addCatalogue, catalogue, loadTexts, showPartTextsIn, showTextsIn, textsLoaded, type Catalogue, type MessageValue, type Namespace } from './texts'

/**
 * An area's built-in texts: the lookup returns the one for the active locale, `text('search')` or
 * `text('rows', { count: 3 })`, and `text.rich` the same with React nodes among the values.
 */
export const messages = <N extends Namespace>(namespace: N) => {
  type Id = keyof Catalogue[N] & string
  const plain = plainMessages(namespace)
  const text = (id: Id, values?: Record<string, MessageValue>) => plain(id, values)
  text.rich = (id: Id, values: Record<string, MessageValue | ReactNode>): ReactNode => {
    const parts = formatOf(namespace, id).format<ReactNode>({ ...values, ...tags })
    return Array.isArray(parts) ? createElement(Fragment, null, ...parts) : parts
  }
  return text
}
