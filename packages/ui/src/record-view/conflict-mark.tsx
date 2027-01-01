import { Check, TriangleAlert, Undo2 } from 'lucide-react'
import { IconMark } from '../primitives/icon-mark'
import { ActionMenu } from './action-menu'
import { text } from './messages'

export type FieldConflict = { user: { name: string }; ago: string; theirValue: string; onKeepMine: () => void; onUseTheirs: () => void }

/** The sign beside the label of a field that someone else saved another value of: it opens what they saved, and the choice between both. */
export const ConflictMark = ({ conflict: { user, ago, theirValue, onKeepMine, onUseTheirs } }: { conflict: FieldConflict }) => {
  const title = text('savedDifferent', { name: user.name })
  return (
    <ActionMenu
      label={title}
      above
      className="inline-flex items-center"
      icon={<IconMark icon={TriangleAlert} label={title} className="text-warning-text" />}
      heading={<p className="break-words"><strong>{user.name}</strong> {text('savedThis', { ago })} <strong>{theirValue}</strong></p>}
      actions={[{ name: text('keepMine'), icon: Check, onRun: onKeepMine }, { name: text('useTheirs'), icon: Undo2, onRun: onUseTheirs }]}
    />
  )
}
