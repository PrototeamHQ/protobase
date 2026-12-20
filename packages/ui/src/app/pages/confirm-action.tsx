import type { ActionModel } from '@protobase/schema'
import { LineText } from '../state/state-reads'
import { Button } from '../../primitives/button'
import { Dialog } from '../../primitives/dialog'
import { useActionMailbox } from '../../mailbox/use-action-mailbox'
import { text } from './messages'
import { introOf, type DialogWording } from './action-wording'

/** The question an action with `confirm` asks before it runs, under the line its block's `wording` gives; one that sends from the person's mailbox offers to connect it first while none is linked. */
export const ConfirmAction = ({ action, label, title = `${label}?`, wording, danger, onCancel, onConfirm }: { action: ActionModel; label: string; title?: string; wording?: DialogWording; danger?: boolean; onCancel: () => void; onConfirm: () => void }) => {
  const mailbox = useActionMailbox(action, undefined)
  return (
    <Dialog
      title={title}
      description={introOf(action, wording)}
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel} {...(wording?.initialFocus === 'cancel' && { 'data-autofocus': '' })}>{text('cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={mailbox.blocked} onClick={onConfirm}>
            <LineText lines={wording?.submit} fallback={label} />
          </Button>
        </>
      }
    >
      {mailbox.notice}
    </Dialog>
  )
}
