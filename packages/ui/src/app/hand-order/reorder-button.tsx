import { ArrowUpDown, Check } from 'lucide-react'
import { ListActionButton, type ListAction } from '../list-action-button'
import { text } from './messages'

/** Turns reordering by hand on, as **Reorder**, and off again, as **Done**. */
export const reorderAction = (sorting: boolean, onChange: (sorting: boolean) => void): ListAction => ({
  id: 'reorder',
  name: sorting ? text('done') : text('reorder'),
  icon: sorting ? Check : ArrowUpDown,
  primary: sorting,
  iconOnPhone: true,
  onRun: () => onChange(!sorting),
})

export const ReorderButton = ({ sorting, onChange, size }: { sorting: boolean; onChange: (sorting: boolean) => void; size?: 'sm' | 'md' }) => <ListActionButton size={size} action={reorderAction(sorting, onChange)} />
