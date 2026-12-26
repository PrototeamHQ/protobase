import { useOptionalAuth } from '../../../auth/auth-provider'
import { PresenceDot } from '../../../presence/presence-dot'
import { usePresence, useShownPeople } from '../../../presence/presence'
import { StatusMark } from '../../../status/status-mark'
import { useStatuses } from '../../../status/use-statuses'
import { otherMembers } from '@protobase/schema/internal'
import type { FieldWidgetProps } from '../field-widget'
import { text } from './messages'
import { rowPeople, rowPeopleWords, type RowPerson } from './row-people'
import { useMembersField } from './use-members-field'

// What shows of the people: one person's presence and status, as a mark's person; several people's presence dots alone.
const Marks = ({ people }: { people: RowPerson[] }) => {
  if (people.length === 1) return <StatusMark {...people[0]!.person} textShown="hover" />
  return people.map(({ id, person }) => person.presence && <PresenceDot key={id} presence={person.presence} />)
}

/**
 * The members a field holds other than the reader, in a sidebar row, as the built-in `members` title names them: one
 * person's presence dot, busy or do-not-disturb mark and status, or several people's presence dots, with each person's
 * presence and status in the tooltip and for screen readers.
 */
export const MembersRow = ({ value }: FieldWidgetProps) => {
  const auth = useOptionalAuth()
  const reader = auth?.state.kind === 'signed-in' ? String(auth.state.user.id) : undefined
  const ids = otherMembers(value, reader)
  useShownPeople(ids)
  const people = rowPeople(ids, usePresence(), useStatuses(ids).data)
  const members = useMembersField(undefined, ids)
  const words = rowPeopleWords(people, (id) => members.member(id)?.name ?? text('unknownMember'))
  if (words === '') return null
  // The words name the people on hover anywhere on the marks, and once for screen readers
  return (
    <span title={words} className="inline-flex min-w-0 items-center">
      <span className="sr-only">{words}</span>
      <span aria-hidden="true" className="pointer-events-none inline-flex min-w-0 items-center gap-0.5 [&_*]:pointer-events-none">
        <Marks people={people} />
      </span>
    </span>
  )
}
