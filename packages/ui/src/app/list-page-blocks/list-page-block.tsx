import { cn } from '../../lib/cn'
import type { BlockProps } from '../pages/blocks/block-props'
import { StoppedNotice } from '../sync/stopped-notice'
import { useListPage } from './list-page-context'

/** The list page's root: its blocks one under another, the dialogs of the list's actions, and above them that its sync stopped. */
export const ListPageBlock = ({ children, className }: BlockProps) => {
  const { dialogs, model } = useListPage()
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3 px-5 py-4', className)}>
      {dialogs}
      {model.sync && <StoppedNotice resource={model.name} />}
      {children}
    </div>
  )
}
