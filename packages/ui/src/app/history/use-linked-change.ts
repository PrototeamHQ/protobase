import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useClient } from '../../data/api-provider'
import { keys } from '../../data/query-keys'

/** The change of a record that a link opened, by its transaction, brought into view once, as soon as it is drawn: when the list it is in is `drawn` too. */
export const useLinkedChange = (resource: string, recordKey: string, transaction: string | undefined, drawn: boolean) => {
  const client = useClient()
  const ref = useRef<HTMLLIElement>(null)
  const shown = useRef<string>(undefined)
  const query = useQuery({
    queryKey: keys.historyChange(resource, recordKey, transaction ?? ''),
    queryFn: async () => (await client.history(resource, recordKey, { transaction: transaction! })).items[0] ?? null,
    enabled: transaction !== undefined,
  })
  const linked = query.data ?? undefined
  useEffect(() => {
    if (!ref.current || shown.current === linked?.id) return
    shown.current = linked?.id
    ref.current.scrollIntoView({ block: 'center' })
  }, [linked?.id, drawn])
  return { linked, ref }
}
