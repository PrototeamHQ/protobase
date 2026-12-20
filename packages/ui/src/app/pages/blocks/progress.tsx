import { useHolds } from '../../state/state-reads'
import type { ProgressProps } from '@protobase/layout'
import { Skeleton } from '../../../primitives/skeleton'
import { frameFor, useScopeStack } from '../record-scope'
import { usePathValue } from '../use-path-value'
import { cn } from '../../../lib/cn'
import { propsOf, type BlockProps } from './block-props'
import { formatTag } from '../../../locale/active-locale'

/** A number as given, or the number in a field of the records around it. */
const useAmount = (amount: number | string | undefined, fallback: number) => {
  const stack = useScopeStack()
  const at = typeof amount === 'string' ? frameFor(stack, amount) : undefined
  const value = usePathValue(at && 'frame' in at ? at.frame : undefined, at && 'path' in at ? at.path : '')
  if (typeof amount === 'number') return amount
  if (amount === undefined) return fallback
  if (at && 'item' in at) return Number(at.item)
  if (value.state === 'ready') return Number(value.value)
  return value.state === 'loading' ? undefined : Number.NaN
}

/** A bar for `value` out of `max` (100 by default), with the numbers beside the label. */
export const ProgressBlock = (props: BlockProps) => {
  const { failed } = propsOf<ProgressProps>(props.node)
  // Only one that may fail reads its condition, so a plain bar draws anywhere
  if (failed === undefined) return <ProgressBar {...props} failed={false} />
  return <FailingProgress {...props} when={failed} />
}

const FailingProgress = ({ when, ...props }: BlockProps & { when: string }) => <ProgressBar {...props} failed={useHolds(when)} />

const ProgressBar = ({ node, className, failed }: BlockProps & { failed: boolean }) => {
  const { value, max, label, barLabel, show } = propsOf<ProgressProps>(node)
  const current = useAmount(value, 0)
  const total = useAmount(max, 100)
  if (current === undefined || total === undefined) return <Skeleton className="h-6 w-full" />
  if (!Number.isFinite(current) || !Number.isFinite(total)) return null
  const share = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0
  // How far it is as the page and a screen reader say it: a share, `81%`, or the two numbers, `81 / 100`
  const shownAmount = show === 'percent' ? `${new Intl.NumberFormat(formatTag(), { style: 'percent' }).format(Math.round(share * 100) / 100)}` : `${current.toLocaleString(formatTag())} / ${total.toLocaleString(formatTag())}`
  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-baseline justify-between gap-2 text-body">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{shownAmount}</span>
      </div>
      <div role="progressbar" aria-label={barLabel ?? label} aria-valuenow={current} aria-valuemin={0} aria-valuemax={total} aria-valuetext={shownAmount} className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
        <div data-failed={failed || undefined} className={failed ? 'h-full rounded-full bg-danger' : share >= 0.9 ? 'h-full rounded-full bg-warning' : 'h-full rounded-full bg-primary'} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  )
}
