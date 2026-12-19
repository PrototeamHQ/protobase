import { useMemo } from 'react'
import type { CallProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useOptionalAuth } from '../../../auth/auth-provider'
import { CallMark } from '../../../calls/call-mark'
import { text } from '../../../calls/messages'
import { RecordCall } from '../../../calls/record-call'
import { useResourceClient } from '../../../data/api-provider'
import { cn } from '../../../lib/cn'
import { filledValue, useValueScope } from '../../dialogs/form-scope'
import { useLayoutRecord } from '../record-scope'
import { propsOf, type BlockProps } from './block-props'

type Member = { id: string; name?: string | null } | undefined

/** A member's name: the one `names` gives, the signed-in person's own, else `others`, else the member itself. */
export const callMemberName = (member: string, { names, others }: Pick<CallProps, 'names' | 'others'>, user: Member) => {
  if (names && Object.hasOwn(names, member)) return names[member]!
  if (user && member === user.id) return user.name || text('you')
  return others ?? member
}

/**
 * The call of the record around it: its mark (Start call, or "Call in progress · Join"), and the call itself while the
 * page joins it at the record's `?call=join` address, through the socket of `function` with `query` filled from the
 * record. Nothing outside a record.
 */
export const CallBlock = ({ node, className }: BlockProps) => {
  const { function: called, query = {}, names, others } = propsOf<CallProps>(node)
  const record = useLayoutRecord()
  const scope = useValueScope()
  const client = useResourceClient(record?.model.name ?? '')
  const auth = useOptionalAuth()
  const user = auth?.state.kind === 'signed-in' ? auth.state.user : undefined
  const filled = useMemo(() => Object.fromEntries(Object.entries(query).flatMap(([key, value]) => {
    const shown = filledValue(scope, value, wholePlaceholder)
    return shown === undefined || shown === null ? [] : [[key, String(shown)]]
  })), [JSON.stringify(query), scope])
  if (!record) return null
  const resource = record.model.name
  const key = String(record.key)
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <CallMark resource={resource} recordKey={key} className="self-start" />
      <RecordCall resource={resource} recordKey={key} url={client.functionSocketUrl(called, filled)} nameOf={(member) => callMemberName(member, { names, others }, user)} />
    </div>
  )
}
