import { scopeValue, stepState, type ProgressStepsProps } from '@protobase/layout'
import { valueText } from '@protobase/schema/internal'
import { StepList } from '../../../step-list/step-list'
import { useScopeStack, valueScopeOf } from '../record-scope'
import { text } from '../messages'
import { propsOf, type BlockProps } from './block-props'

const stateWords = { done: 'stepDone', running: 'stepRunning', failed: 'stepFailed', pending: 'stepPending' } as const

/**
 * A `ProgressSteps` block: the steps of the list its record holds, each with how far it is, in a live region, so a
 * screen reader hears a step start, end or fail as the record reads again.
 */
export const ProgressStepsBlock = ({ node, className }: BlockProps) => {
  const { source, label = 'label', state = 'state' } = propsOf<ProgressStepsProps>(node)
  const rows = scopeValue(valueScopeOf(useScopeStack()), source)
  const steps = (Array.isArray(rows) ? rows : []).map((row) => {
    const step = typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {}
    const shown = stepState(step[state])
    // The icon says how far it is on screen; the words say it to a screen reader
    return { label: `${valueText(step[label])}`, state: shown, said: text(stateWords[shown]) }
  })
  return (
    <div aria-live="polite" className={className}>
      <StepList steps={steps} />
    </div>
  )
}
