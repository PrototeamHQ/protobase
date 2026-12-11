import { BellOff, BellRing } from 'lucide-react'
import type { PushFailure } from '../push/push-failure'
import type { PushState } from '../push/push-flow'
import { Button } from '../../primitives/button'
import { text } from './messages'
import { pushFailureText } from './push-failure-text'

export type PushControlProps = {
  state: PushState | 'loading'
  /** The page runs in the iOS or Android app: there `unsupported` means its build has no push, which the bell says. */
  inApp?: boolean
  /** Turning push on or off is under way: the button spins and cannot be pressed again. */
  busy?: boolean
  /** Why turning push on or off last failed, said in place of the offer, with a way to try turning it on again. */
  failure?: PushFailure | undefined
  /** Called straight from the button's click, as turning push on must be. */
  onTurnOn: () => void
  onTurnOff: () => void
}

/**
 * Push for this device at the foot of the panel: an offer to turn it on, or why turning it on failed, that it is on
 * with a way to turn it off, that the browser blocks it and how to allow it, or, in an app whose build has no push, that
 * it cannot get it yet. Nothing while it is not known yet, or where a browser cannot get it.
 */
export const PushControl = ({ state, inApp = false, busy = false, failure, onTurnOn, onTurnOff }: PushControlProps) => {
  if (state === 'loading' || (state === 'unsupported' && !inApp)) return null
  if (state === 'unsupported') {
    return (
      <div className="flex items-center gap-2 border-t px-3 py-2.5 text-xs text-muted-foreground">
        <BellOff className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{text('pushUnavailable')}</span>
        <Button size="sm" variant="primary" disabled>
          {text('turnOn')}
        </Button>
      </div>
    )
  }
  if (state === 'blocked') {
    return (
      <p className="flex gap-2 border-t px-3 py-2.5 text-xs text-muted-foreground">
        <BellOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {text('pushBlocked')}
      </p>
    )
  }
  const on = state === 'on'
  const failed = !on && failure
  return (
    <div className="flex items-center gap-2 border-t px-3 py-2.5 text-xs text-muted-foreground">
      <BellRing className="size-3.5 shrink-0" aria-hidden />
      {failed ? (
        <span role="alert" className="min-w-0 flex-1 text-danger-text">
          {pushFailureText(failed)}
        </span>
      ) : (
        <span className="min-w-0 flex-1">{text(on ? 'pushOn' : 'pushOff')}</span>
      )}
      <Button size="sm" variant={on ? 'secondary' : 'primary'} loading={busy} onClick={on ? onTurnOff : onTurnOn}>
        {text(on ? 'turnOff' : failed && failed.kind !== 'off-not-stored' ? 'tryAgain' : 'turnOn')}
      </Button>
    </div>
  )
}
