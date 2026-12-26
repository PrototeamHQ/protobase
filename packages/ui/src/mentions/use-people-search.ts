import { useEffect, useRef, useState } from 'react'
import { useDebounced } from '../lib/use-debounced'
import type { PickedUser } from './mention-text'

type PeoplePage = { people: readonly PickedUser[]; next?: string }

/** Finds the people whose name matches the text typed after `@`, such as the members of a channel. */
export type PeopleSearch<Result = readonly PickedUser[]> = (query: string, after?: string) => Promise<Result>

/** A mention search that can return a complete list or a page and its continuation. */
export type MentionPeopleSearch = PeopleSearch<readonly PickedUser[] | PeoplePage>

type Found = { people: readonly PickedUser[]; paged?: boolean; more?: () => void } | { failed: true }

const isPage = (result: readonly PickedUser[] | PeoplePage): result is PeoplePage => 'people' in result

/**
 * Ask after the query settles and keep the last answer while the next is on its way. A page is read only when asked
 * for, and an answer to a query since changed is dropped.
 */
export const usePeopleSearch = (search: MentionPeopleSearch | undefined, query: string | undefined): Found | undefined => {
  const settled = useDebounced(query, 150)
  const [found, setFound] = useState<Found>()
  const latest = useRef(search)
  latest.current = search
  const asked = useRef(query)
  asked.current = query
  useEffect(() => {
    const ask = latest.current
    if (settled === undefined || !ask) return
    let current = true
    let loading = false
    const load = async (after?: string, read: readonly PickedUser[] = []) => {
      if (!current || loading || (after !== undefined && asked.current !== settled)) return
      loading = true
      try {
        const result = await (after === undefined ? ask(settled) : ask(settled, after))
        if (!current) return
        if (!isPage(result)) {
          setFound({ people: result })
          return
        }
        const people = [...read, ...result.people]
        const next = result.next
        setFound({ people, paged: true, ...(next !== undefined && { more: () => void load(next, people) }) })
      } catch {
        if (current) setFound({ failed: true })
      } finally {
        loading = false
      }
    }
    void load()
    return () => {
      current = false
    }
  }, [settled])
  return query === undefined ? undefined : found
}
