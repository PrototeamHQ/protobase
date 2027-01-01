import { useState } from 'react'
import type { SyncItem } from '@protobase/client'
import { Button } from '../../primitives/button'
import { ResponsiveDialog } from '../../primitives/responsive-dialog'
import { ErrorBanner } from '../error-banner'
import { ChangeRow } from '../history/change-row'
import { text } from './messages'
import type { RecordSyncState } from './use-record-sync'
import { SyncSides, type SideChange } from './sync-sides'
import type { Side } from './use-sides'
import { whatHappened, type Told } from './what-happened'

export type SyncDialogProps = Told & {
  item: SyncItem
  label: string
  /** Where what to do is chosen: `here`, `elsewhere` for who has it in their form or when there is nothing to choose, or `forbidden` to the reader. */
  choices: 'here' | 'elsewhere' | 'forbidden'
  /** Whether the other system has the record, and so a value to go back to. */
  inSource: boolean
  settle: RecordSyncState['settle']
  onClose: () => void
}

export const titleOf = ({ item, label, source }: Pick<SyncDialogProps, 'item' | 'label' | 'source'>) =>
  text(item.state === 'conflict' ? 'titleConflict' : item.state === 'failed' ? 'titleRefused' : 'titleWaiting', { label, source })

/** What happened to a field whose value here is not in the other system: in a sentence, then each change in order, and what the reader can do. */
export const SyncDialog = ({ onClose, ...props }: SyncDialogProps) => {
  const { item, source, label, show, choices, inSource, settle } = props
  const [side, setSide] = useState<Side>()
  const choosesSide = choices === 'here' && item.state === 'conflict'
  const author = item.changed_by?.name ?? item.changed_by?.id ?? text('someoneThere')
  const keep = (kept: 'ours' | 'theirs') => settle.mutate({ keep: { [item.field]: kept } }, { onSuccess: onClose })
  const change = (of: Side, who: string, verb: string, at: string | null, before: unknown, after: unknown): SideChange => ({ side: of, who, verb, ...(at !== null && { at }), fields: [{ name: item.field, label, before: show(before) || '—', after: show(after) || '—' }] })
  const changes = [
    change('mine', author, text('changedHere'), item.changed_at, item.old_value, item.new_value),
    ...(item.state !== 'conflict' && item.source_at === null ? [] : [change('theirs', item.source_by ?? source, text('changedThere', { source }), item.source_at, item.old_value, item.source_value)]),
  ].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title={titleOf(props)}
      description={whatHappened(item, props)}
      actions={
        <>
          {choices === 'here' && !choosesSide && inSource && <Button disabled={settle.isPending} onClick={() => keep('theirs')}>{text('revert')}</Button>}
          <Button onClick={onClose}>{text('close')}</Button>
          {choosesSide && <Button variant="primary" disabled={side === undefined} loading={settle.isPending} onClick={() => keep(side === 'mine' ? 'ours' : 'theirs')}>{text('save')}</Button>}
        </>
      }
    >
      {settle.error && <ErrorBanner title={text('notSettled')} error={settle.error} />}
      {choosesSide ? (
        <div className="mt-3"><SyncSides name={`side-${item.field}`} changes={changes} value={side} onChange={setSide} /></div>
      ) : (
        <ol className="mt-3 divide-y divide-border">
          {changes.map(({ side: of, ...one }) => <ChangeRow key={of} {...one} />)}
        </ol>
      )}
      {choices === 'forbidden' && <p className="mt-4 text-muted-foreground">{text('mayNotChoose')}</p>}
    </ResponsiveDialog>
  )
}
