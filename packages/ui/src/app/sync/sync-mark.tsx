import { useState } from 'react'
import { CircleAlert, CloudUpload, EyeOff, History, TriangleAlert, Undo2 } from 'lucide-react'
import { IconMark } from '../../primitives/icon-mark'
import { Segmented } from '../../primitives/segmented'
import { ActionMenu, type RailAction } from '../../record-view'
import { titleOf, SyncDialog, type SyncDialogProps } from './sync-dialog'
import { text } from './messages'
import { isOpen } from './use-record-sync'
import type { Side } from './use-sides'
import { whatHappened } from './what-happened'

/** What whoever made a change can do about it in their form, where Save applies the side shown. */
export type SyncChoice = { side: Side; onSide: (side: Side) => void; onRevert: () => void; onIgnore: () => void }

type Props = Omit<SyncDialogProps, 'onClose' | 'choices'> & {
  /** For who made the change and has it in their form; without it the sign says what happened. */
  choice?: SyncChoice
  /** Whether the reader may change the field. */
  canChoose: boolean
}

/** The sign beside a synced field's label: on its way, or waiting for a person. It says what happened, and lets whoever made the change choose. */
export const SyncMark = ({ choice, canChoose, ...dialog }: Props) => {
  const { item, source, inSource, settle } = dialog
  const [open, setOpen] = useState(false)
  const title = titleOf(dialog)
  const running = settle.isPending
  const happened: RailAction = { name: text('whatHappened'), icon: History, onRun: () => setOpen(true) }
  return (
    <>
      {choice && isOpen(item) ? (
        <ActionMenu
          label={title}
          above
          className="inline-flex items-center"
          icon={<IconMark icon={CircleAlert} label={title} className="text-danger-text" />}
          heading={
            <>
              <p>{whatHappened(item, dialog)}</p>
              {inSource && item.refusal !== 'gone' && (
                <p className="mt-2">
                  <Segmented label={text('valueShown')} value={choice.side} options={[{ value: 'mine', label: text('mine') }, { value: 'theirs', label: source }]} onChange={choice.onSide} />
                </p>
              )}
            </>
          }
          actions={[...(inSource ? [{ name: text('revert'), icon: Undo2, onRun: choice.onRevert, running }] : []), { name: text('ignore'), icon: EyeOff, onRun: choice.onIgnore, running }, happened]}
        />
      ) : (
        <button type="button" aria-haspopup="dialog" aria-label={title} onClick={() => setOpen(true)} className="inline-flex items-center">
          <IconMark icon={isOpen(item) ? TriangleAlert : CloudUpload} label={title} className={isOpen(item) ? 'text-warning-text' : 'text-muted-foreground'} />
        </button>
      )}
      {open && <SyncDialog {...dialog} choices={choice || !isOpen(item) ? 'elsewhere' : canChoose ? 'here' : 'forbidden'} onClose={() => setOpen(false)} />}
    </>
  )
}
