import { useCallback, useMemo, useState } from 'react'
import type { ActionGroupProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { ActionGroupProvider, type ActionRan } from '../action-outcome'
import { propsOf, type BlockProps } from './block-props'
import { text } from '../messages'

type Said = { failed: boolean; line: string }

/**
 * An `ActionGroup`: its `Action`s as one part. While one runs every button of it is held, or from the first answer on
 * with `hold` `answered`; what they say none of themselves shows in one line they share, under the part or above it,
 * a `quiet` flow's success none; with `line` `replace` a failure takes the place of the part, its buttons too.
 * `lineClassName` gives the line its own look in place of the default.
 */
export const ActionGroupBlock = ({ node, children, className }: BlockProps) => {
  const { hold = 'running', line = 'bottom', lineClassName } = propsOf<ActionGroupProps>(node)
  const [running, setRunning] = useState(0)
  const [said, setSaid] = useState<Said>()
  const [answered, setAnswered] = useState(false)
  const failed = useCallback((error: unknown) => {
    setSaid({ failed: true, line: error instanceof Error ? error.message : text('somethingWrong') })
    setAnswered(true)
    return true
  }, [])
  // A quiet flow's success says nothing, and clears what an earlier run said
  const ran = useCallback(({ label, quiet }: ActionRan) => {
    setSaid(quiet ? undefined : { failed: false, line: text('groupDone', { label }) })
    setAnswered(true)
    return true
  }, [])
  const busy = useCallback((on: boolean) => setRunning((count) => Math.max(0, count + (on ? 1 : -1))), [])
  const group = useMemo(() => ({ failed, ran, busy }), [failed, ran, busy])
  // `none` holds no button, so one that stays pressable while it runs, such as Try again, keeps its focus
  const held = hold !== 'none' && (running > 0 || (hold === 'answered' && answered))
  const shown = said && (
    <p role={said.failed ? 'alert' : 'status'} className={lineClassName ?? cn('text-sm', said.failed ? 'text-danger-text' : 'text-muted-foreground')}>
      {said.line}
    </p>
  )
  // A failure that takes the part's place leaves nothing to press again, as Try again's refusal does
  if (line === 'replace' && said?.failed) return <div className={cn('flex flex-col gap-2', className)}>{shown}</div>
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {line === 'top' && shown}
      {/* A disabled fieldset holds every button inside it at once */}
      <fieldset disabled={held} className="contents">
        <ActionGroupProvider value={group}>{children}</ActionGroupProvider>
      </fieldset>
      {line !== 'top' && shown}
    </div>
  )
}
