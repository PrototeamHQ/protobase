import type { PersonStatus } from '@protobase/client'
import type { ShownMark } from '../../../app-shell/nav'
import { personWords } from '../../../app-shell/record-marks'
import { presenceOf, type PresenceByUser } from '../../../presence/presence'

/** One person a sidebar row's members field holds, with their presence and status as a mark's person shows them. */
export type RowPerson = { id: string; person: NonNullable<ShownMark['person']> }

/** Each person of `ids`, with their presence and status, each left out when the app gives none for them. */
export const rowPeople = (ids: readonly string[], presence: PresenceByUser | undefined, statuses: readonly PersonStatus[] | undefined): RowPerson[] => {
  const statusOf = new Map((statuses ?? []).map((status) => [status.userId, status]))
  return ids.map((id) => {
    const status = statusOf.get(id)
    const shown = presenceOf(presence, id)
    return { id, person: { ...(status && { status }), ...(shown && { presence: shown }) } }
  })
}

/**
 * What a row's people are, for screen readers and its tooltip: one person's presence and status alone, as the row's
 * title names them; several each by name, then their presence and status. Empty when nothing is known of anyone.
 */
export const rowPeopleWords = (people: readonly RowPerson[], nameOf: (id: string) => string): string => {
  const known = (person: RowPerson) => personWords(person.person).filter((word): word is string => typeof word === 'string' && word !== '')
  if (people.length === 1) return known(people[0]!).join(', ')
  if (people.every((person) => known(person).length === 0)) return ''
  return people.map((person) => [nameOf(person.id), ...known(person)].join(', ')).join('; ')
}
