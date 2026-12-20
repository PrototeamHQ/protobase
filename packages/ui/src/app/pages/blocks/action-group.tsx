import { useCallback, useMemo, useState } from 'react'
import type { ActionGroupProps } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { ActionGroupProvider } from '../action-outcome'
import { propsOf, type BlockProps } from './block-props'
import { text } from '../messages'

type Said = { failed: boolean; line: string }

/**
 * An `ActionGroup`: its `Action`s as one part. While one runs every button of it is held, or from the first answer on
 * with `hold` `answered`; what they say none of themselves shows in one line they share, under the part or above it.
 */
export const ActionGroupBlock = ({ node, children, className }: BlockProps) => {
  const { hold = 'running', line = 'bottom' } = propsOf<ActionGroupProps>(node)
  const [running, setRunning] = useState(0)
  const [said, setSaid] = useState<Said>()
  const failed = useCallback((error: unknown) => {
    setSaid({ failed: true, line: error instanceof Error ? error.message : text('somethingWrong') })
    return true
  }, [])
  const ran = useCallback((label: string) => {
    setSaid({ failed: false, line: text('groupDone', { label }) })
    return true
  }, [])
  const busy = useCallback((on: boolean) => setRunning((count) => Math.max(0, count + (on ? 1 : -1))), [])
  const group = useMemo(() => ({ failed, ran, busy }), [failed, ran, busy])
  const held = running > 0 || (hold === 'answered' && said !== undefined)
  const shown = said && (
    <p role={said.failed ? 'alert' : 'status'} className={cn('text-sm', said.failed ? 'text-danger-text' : 'text-muted-foreground')}>
      {said.line}
    </p>
  )
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {line === 'top' && shown}
      {/* A disabled fieldset holds every button inside it at once */}
      <fieldset disabled={held} className="contents">
        <ActionGroupProvider value={group}>{children}</ActionGroupProvider>
      </fieldset>
      {line === 'bottom' && shown}
    </div>
  )
}
