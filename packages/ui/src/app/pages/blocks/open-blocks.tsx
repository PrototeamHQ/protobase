import type { CloseProps, OpenProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { Button } from '../../../primitives/button'
import { useSetOpen } from '../../state/page-state'
import { useHolds } from '../../state/state-reads'
import { propsOf, type BlockProps } from './block-props'

/** An `Open`: a link-styled button that opens the part `@open.<name>` shows, saying whether it is open unless `expanded` is false. */
export const OpenBlock = ({ node, className }: BlockProps) => {
  const { name, label, expanded } = propsOf<OpenProps>(node)
  const setOpen = useSetOpen()
  const open = useHolds(`@open.${name}`)
  return (
    <button type="button" {...(expanded !== false && { 'aria-expanded': open })} className={cn('font-medium text-primary-text hover:underline', className)} onClick={() => setOpen(name, true)}>
      {label}
    </button>
  )
}

/** A `Close`: a button that closes the page's `Open` of `name` again, such as Cancel beside Save. */
export const CloseBlock = ({ node, className }: BlockProps) => {
  const { name, label } = propsOf<CloseProps>(node)
  const setOpen = useSetOpen()
  return (
    <Button className={className} onClick={() => setOpen(name, false)}>
      {label}
    </Button>
  )
}
