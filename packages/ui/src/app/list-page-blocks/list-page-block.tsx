import { cn } from '../../lib/cn'
import type { BlockProps } from '../pages/blocks/block-props'
import { useListPage } from './list-page-context'

/** The list page's root: its blocks one under another, and the dialogs of the list's actions. */
export const ListPageBlock = ({ children, className }: BlockProps) => {
  const { dialogs } = useListPage()
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3 px-5 py-4', className)}>
      {dialogs}
      {children}
    </div>
  )
}
