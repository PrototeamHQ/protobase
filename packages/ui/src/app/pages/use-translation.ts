import { formatText, namespacedKey, type NamespaceKey, type TextNamespace } from '@protobase/layout'
import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useClient } from '../../data/api-provider'
import { keys } from '../../data/query-keys'
import { useAppTexts } from './app-texts'

/**
 * The app's own texts of the namespace `ns` (`locales/<lng>/<ns>.json`, `translation` for the default one) in the
 * user's language, for the app's own React components, as react-i18next's `useTranslation(ns)`: `t(key, values)` formats
 * a message as plain text, or gives its key while the texts load (`ready` is then false) or when they lack it.
 */
export const useTranslation = <N extends TextNamespace>(ns: N) => {
  const client = useClient()
  // The language `/meta` gave the app's texts in, so the namespace is read again when it changes
  const language = useAppTexts()?.locale ?? ''
  const query = useQuery({ queryKey: keys.texts(ns, language), queryFn: () => client.texts(ns), staleTime: Infinity })
  const t = useCallback((key: NamespaceKey<N>, values?: Record<string, unknown>) => (query.data ? formatText(query.data, namespacedKey(ns, key), values) : key), [query.data, ns])
  return { t, ready: query.isSuccess, language: query.data?.locale }
}
