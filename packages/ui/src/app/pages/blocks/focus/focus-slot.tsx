import type { FocusSlotProps } from '@protobase/layout'
import { FocusSlot } from '../../../../focus-page'
import { cn } from '../../../../lib/cn'
import { propsOf, type BlockProps } from '../block-props'

/**
 * Its children in a zone of the focus page's bar. What shows and the page's primary buttons move to a bar at the bottom
 * while the bar is narrow, as on a phone, in reach of the thumb.
 */
export const FocusSlotBlock = ({ node, children, className }: BlockProps) => {
  const { zone, fallback = false } = propsOf<FocusSlotProps>(node)
  return (
    <FocusSlot zone={zone} fallback={fallback} thumb={zone === 'mode' || zone === 'primary'}>
      <div className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>{children}</div>
    </FocusSlot>
  )
}
