import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OrganizationPerson, PersonStatus } from '@protobase/client'
import { useOptionalAuth } from '../auth/auth-provider'
import { keys } from '../data/query-keys'
import { useStatuses } from '../status/use-statuses'

/** How old the list must be before an id it lacks, such as a newcomer's, reads it again. */
export const unknownIdRefetchMs = 10_000

/** Whether an id the list lacks reads it again: once it has loaded, is not being read, and is old enough. */
export const asksAgainFor = (query: { isSuccess: boolean; isFetching: boolean; dataUpdatedAt: number }, now = Date.now()) =>
  query.isSuccess && !query.isFetching && now - query.dataUpdatedAt >= unknownIdRefetchMs

/** A member, with their status in an app with `status: {}` when they have one that holds (see `useStatuses`). */
export type Member = OrganizationPerson & { status?: PersonStatus }

export type MembersResult = UseQueryResult<Member[]> & {
  /** The member with this user id; an unknown one reads the list again (see `asksAgainFor`). */
  member: (id: string) => Member | undefined
  search: (q: string) => Promise<OrganizationPerson[]>
}

/** The members, each with their status when they have one. */
export const withStatuses = (people: readonly OrganizationPerson[], statuses: readonly PersonStatus[]): Member[] => {
  const byUser = new Map(statuses.map((status) => [status.userId, status]))
  return people.map((person) => {
    const status = byUser.get(person.id)
    return status ? { ...person, status } : person
  })
}

/** Reads the current organization's directory, or searches a page of the app's people and looks up missing ids. */
export const useMembers = (searchText = ''): MembersResult => {
  const auth = useOptionalAuth()
  const user = auth?.state.kind === 'signed-in' ? auth.state.user : undefined
  const organizations = auth?.session.organizations
  const all = Boolean(auth?.organizations)
  const directory = Boolean(all || auth?.peopleDirectory)
  const q = searchText.trim()
  const query = useQuery({
    queryKey: all ? keys.members(user?.id ?? '') : [...keys.members(user?.id ?? ''), q],
    enabled: directory && user !== undefined,
    queryFn: async () => all ? organizations!.people() : (await organizations!.peoplePage({ q })).people,
  })

  // Rendering many messages can ask for many missing authors together. Read their ids in batches after render.
  const [lookup, setLookup] = useState<{ user: string | undefined; ids: string[] }>()
  const wanted = lookup?.user === user?.id ? lookup?.ids ?? [] : []
  const pending = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => {
    clearTimeout(timer.current)
    timer.current = undefined
    pending.current.clear()
  }, [user?.id])
  const found = useQuery({
    queryKey: [...keys.members(user?.id ?? ''), 'ids', wanted],
    enabled: directory && user !== undefined && !all && wanted.length > 0,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === user?.id ? previous : undefined,
    queryFn: async () => {
      const batches = []
      for (let first = 0; first < wanted.length; first += 100) batches.push(organizations!.peoplePage({ ids: wanted.slice(first, first + 100) }))
      return (await Promise.all(batches)).flatMap(({ people }) => people)
    },
  })
  const ids = [...(query.data ?? []), ...(found.data ?? [])].map(({ id }) => id)
  const statuses = useStatuses(ids).data
  const data = useMemo(() => query.data && (statuses ? withStatuses(query.data, statuses) : query.data), [query.data, statuses])
  const byId = useMemo(() => new Map([...(statuses ? withStatuses(found.data ?? [], statuses) : found.data ?? []), ...(data ?? [])].map((person) => [person.id, person])), [data, found.data, statuses])
  const { refetch } = query
  const member = useCallback(
    (id: string) => {
      const person = byId.get(id)
      if (!person && all && asksAgainFor(query)) setTimeout(() => void refetch(), 0)
      if (!person && directory && !all && user && !wanted.includes(id)) {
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
    [all, byId, directory, query, refetch, user, wanted],
  )
  const search = async (q: string) => {
    if (!directory) return []
    return all ? query.data ?? [] : (await organizations?.peoplePage({ q: q.trim() }))?.people ?? []
  }
  return { ...query, data, member, search } as MembersResult
}
