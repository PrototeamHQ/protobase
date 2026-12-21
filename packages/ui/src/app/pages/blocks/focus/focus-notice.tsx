import type { FocusNoticeProps } from '@protobase/layout'
import { FocusNotice } from '../../../../focus-page'
import { propsOf, type BlockProps } from '../block-props'

/** A strip under the focus page's bar, one at a time by `level`, which pushes the surface down; its buttons wrap under it on a phone. */
export const FocusNoticeBlock = ({ node, children, slots }: BlockProps) => {
  const { level } = propsOf<FocusNoticeProps>(node)
  return (
    <FocusNotice level={level} {...(slots.actions !== undefined && { actions: slots.actions })}>
      {children}
    </FocusNotice>
  )
}
