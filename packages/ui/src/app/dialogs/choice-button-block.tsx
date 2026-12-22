import { flushSync } from 'react-dom'
import type { ChoiceButtonProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { Button } from '../../primitives/button'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { useFormInput } from './flow-form'
import { filledValue, useValueScope } from './form-scope'
import { useHolds } from '../state/state-reads'

/**
 * A `ChoiceButton` block: a button in the form, such as on each row of a function read's answer, that answers the input
 * `name` with its `value`, filled from the row around it, and presses the form's own button. The answer is in the form
 * before the press sends it, so the calls after it read this row's.
 */
export const ChoiceButtonBlock = ({ node, className }: BlockProps) => {
  const { name, value, label, variant = 'secondary', disabled } = propsOf<ChoiceButtonProps>(node)
  const scope = useValueScope()
  // Held while its condition holds, such as a plan the app cannot move to, and while the form sends, so a second press
  // sends nothing twice
  const held = useHolds(disabled)
  const sending = useHolds('@form.sending')
  const shown = typeof label === 'string' ? label : name
  const input = useFormInput(name, { label: shown, required: false, fallback: undefined })
  const chosen = filledValue(scope, value, wholePlaceholder)
  return (
    <Button type="submit" variant={variant} className={className} disabled={held || sending} onClick={() => flushSync(() => input.choose(chosen))}>
      {shown}
    </Button>
  )
}
