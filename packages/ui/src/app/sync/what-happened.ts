import type { SyncItem } from '@protobase/client'
import { asSentence } from '@protobase/schema/internal'
import { text } from './messages'

export type Told = {
  /** The other system, as people call it. */
  source: string
  /** A value as the record page shows the field's; empty for none. */
  show: (value: unknown) => string
  /** Whether the reader made the change. */
  you: boolean
  /** Whether changes wait until the other system works again. */
  held?: boolean
}

const conflict = (item: SyncItem, { source, show, you }: Told) => {
  const when = item.source_at === null ? 'also' : item.source_at < item.changed_at ? 'before' : 'after'
  const saved = you ? text('youSaved') : text('theySaved', { who: item.changed_by?.name ?? text('someone') })
  return text(show(item.source_value) === '' ? 'cleared' : 'changed', { when, them: item.source_by ?? text('someoneThere'), saved, source })
}

/** What happened to a change the other system does not have, in a sentence. It repeats neither value, which the field and the timeline show. */
export const whatHappened = (item: SyncItem, told: Told) => {
  const { source, you, held } = told
  if (item.state === 'conflict') return conflict(item, told)
  if (item.state !== 'failed') return text(held ? 'held' : 'waiting', { source })
  if (item.refusal === 'gone') return text('gone', { source })
  if (item.refusal === 'failing') return text('failing', { source })
  const reason = item.reason ? asSentence(item.reason) : undefined
  if (item.refusal !== 'forbidden') return reason ? text('rejected', { source, reason }) : text('rejectedSilently', { source })
  const who = you ? text('youObject') : (item.changed_by?.name ?? text('someone'))
  return reason ? text('notAllowed', { source, who, reason }) : text('notAllowedSilently', { source, who })
}

/** What happened to the reader's changes of a record that the other system does not have, and what they can do. */
export const unsentText = (items: readonly SyncItem[], source: string) => {
  const conflicts = items.filter((item) => item.state === 'conflict').length
  const id = conflicts === items.length ? 'unsentConflicts' : conflicts === 0 ? 'unsentRefused' : 'unsentBoth'
  return text(id, { count: items.length, source })
}
