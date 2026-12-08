import type { BlockProps } from '../pages/blocks/block-props'

/** A `Dialog` block, the root of a dialog: what it holds, one under another. Its title and description the dialog draws. */
export const DialogBlock = ({ children, className }: BlockProps) => <div className={className ?? 'flex flex-col gap-4'}>{children}</div>
