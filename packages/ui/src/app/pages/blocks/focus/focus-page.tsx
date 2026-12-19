import { cn } from '../../../../lib/cn'
import type { BlockProps } from '../block-props'

/**
 * A focus tree's root: its children are the surface, which takes the page's room under the bar. The page around it,
 * with its bar, Save and the record's actions, is the record's focus page; the focus page does not scroll, so the
 * surface scrolls itself when it holds more than fits, such as a long text.
 */
export const FocusPageBlock = ({ children, className }: BlockProps) => <div className={cn('min-h-0 flex-1 overflow-y-auto', className)}>{children}</div>
