import type { FocusActionsProps } from '@protobase/layout'
import { useFocusBarNames } from '../../../focus/focus-bar-names'
import { propsOf, type BlockProps } from '../block-props'

/**
 * Shows the record's declared actions it names by name in the focus page's bar, while there is room; the bar draws
 * them, permitted ones only, and the rest stay behind "...". It draws nothing where it sits.
 */
export const FocusActionsBlock = ({ node }: BlockProps) => {
  useFocusBarNames(propsOf<FocusActionsProps>(node).names)
  return null
}
