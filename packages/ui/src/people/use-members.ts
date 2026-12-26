import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthSession, OrganizationPerson, PersonStatus } from '@protobase/client'
import { useOptionalAuth } from '../auth/auth-provider'
import { keys } from '../data/query-keys'
import { useDebounced } from '../lib/use-debounced'
import { useStatuses } from '../status/use-statuses'
import { batchPeople } from './batch-people'

type PeoplePageRead = NonNullable<AuthSession['organizations']['peoplePage']>
const peopleById = batchPeople(async (read: PeoplePageRead, ids) => (await read({ ids })).people, ({ id }) => id)

/** How old the list must be before an id it lacks, such as a newcomer's, reads it again. */
export const unknownIdRefetchMs = 10_000

/** Whether an id the list lacks reads it again: once it has loaded, is not being read, and is old enough. */
export const asksAgainFor = (query: { isSuccess: boolean; isFetching: boolean; dataUpdatedAt: number }, now = Date.now()) =>
  query.isSuccess && !query.isFetching && now - query.dataUpdatedAt >= unknownIdRefetchMs

/** A member, with their status in an app with `status: {}` when they have one that holds (see `useStatuses`). */
export type Member = OrganizationPerson & { status?: PersonStatus }

type MembersPage = { people: OrganizationPerson[]; next?: string }

/** The members, each with their status when they have one. */
export const withStatuses = (people: readonly OrganizationPerson[], statuses: readonly PersonStatus[]): Member[] => {
  const byUser = new Map(statuses.map((status) => [status.userId, status]))
  return people.map((person) => {
    const status = byUser.get(person.id)
    return status ? { ...person, status } : person
  })
}

/** Searches directory pages for a picker, and looks up missing names by user id in batches. */
export const useMembers = (searchText?: string, ids: readonly string[] = []) => {
  const auth = useOptionalAuth()
  const user = auth?.state.kind === 'signed-in' ? auth.state.user : undefined
  const organizations = auth?.session.organizations
  const peoplePage = organizations?.peoplePage
  const directory = Boolean(auth?.peopleDirectory)
  const q = searchText?.trim().slice(0, 100)
  const settled = useDebounced(q, 150)
  const ready = q === settled
  const key = keys.members(user?.id ?? '')
  const query = useInfiniteQuery({
    queryKey: [...key, 'page', peoplePage ? settled : undefined],
    enabled: directory && user !== undefined && (!peoplePage || (ready && settled !== undefined)),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<MembersPage> =>
      peoplePage ? peoplePage({ q: settled ?? '', ...(pageParam !== undefined && { after: pageParam }) }) : { people: await organizations!.people() },
    getNextPageParam: (page) => page.next,
  })

  // Rendering many messages can ask for many missing authors together. Read their ids in batches after render.
  const [lookup, setLookup] = useState<{ user: string | undefined; ids: string[] }>()
  const wanted = [...new Set([...ids, ...(lookup?.user === user?.id ? lookup?.ids ?? [] : [])])].sort()
  const pending = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => {
    clearTimeout(timer.current)
    timer.current = undefined
    pending.current.clear()
  }, [user?.id])
  const found = useQuery({
    queryKey: [...key, 'ids', wanted],
    enabled: directory && user !== undefined && Boolean(peoplePage) && wanted.length > 0,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === user?.id ? previous : undefined,
    queryFn: () => peopleById(peoplePage!, user!.id, wanted),
  })
  const listed = useMemo(() => query.data?.pages.flatMap(({ people }) => people), [query.data])
  const listedIds = [...(listed ?? []), ...(found.data ?? [])].map(({ id }) => id)
  const statuses = useStatuses(listedIds).data
  const data = useMemo(() => listed && (statuses ? withStatuses(listed, statuses) : listed), [listed, statuses])
  const byId = useMemo(() => new Map<string, Member>([...(statuses ? withStatuses(found.data ?? [], statuses) : found.data ?? []), ...(data ?? [])].map((person) => [person.id, person])), [data, found.data, statuses])
  const { refetch } = query
  const member = useCallback(
    (id: string) => {
      const person = byId.get(id)
      if (!person && !peoplePage && asksAgainFor(query)) setTimeout(() => void refetch(), 0)
      if (!person && directory && peoplePage && user && !wanted.includes(id)) {
        pending.current.add(id)
        timer.current ??= setTimeout(() => {
          const ids = [...pending.current]
          pending.current.clear()
          timer.current = undefined
          setLookup((previous) => ({
            user: user.id,
            ids: [...new Set([...(previous?.user === user.id ? previous.ids : []), ...ids])],
          }))
        }, 0)
      }
      return person
    },
    [byId, directory, peoplePage, query, refetch, user, wanted],
  )
  const search = async (q: string, after?: string) => {
    if (!directory) return { people: [] }
    return peoplePage ? peoplePage({ q: q.trim().slice(0, 100), ...(after !== undefined && { after }) }) : { people: listed ?? [] }
  }
  return {
    data: !peoplePage || ready ? data : undefined, member, search, paged: Boolean(peoplePage), directory,
    isLoading: query.isLoading || found.isLoading || (Boolean(peoplePage) && !ready), isError: (query.isError && ready) || found.isError,
    more: ready && query.hasNextPage,
    loadMore: () => ready && query.hasNextPage && !query.isFetching && query.fetchNextPage({ cancelRefetch: false }),
  }
}
