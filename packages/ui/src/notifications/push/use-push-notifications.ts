import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../auth/auth-provider'
import type { PushFailure } from './push-failure'
import { pushSwitch } from './push-switch'
import type { PushState } from './push-flow'
import { watchNotificationPermission } from './watch-permission'

/**
 * Push on this device for the signed-in user, for a bell or an app's own button: `state` is `loading` until known,
 * then `unsupported` (hide the button: no push here, such as a tab on iPhone and iPad, an app without a VAPID key, or
 * an iOS or Android app built without push; `inApp` tells the iOS or Android app, where the bell says so instead),
 * `off`, `on` or `blocked` (the user refused notifications in the browser's or the phone's settings). Call `turnOn`
 * from a click: a browser asks for permission only during one, and only someone signed in as themselves can turn push
 * on. `busy` is true while either is under way, and `failure` says why the last `turnOn` or `turnOff` failed, which
 * also goes to the console, until the next one. `turnOff` ends push on this device and removes its device, and the
 * app does not turn push on again by itself. `state` is read again on a return to the page, when the browser says the
 * permission changed, and on `refresh`, such as when the bell opens after the app registered push by itself.
 */
export const usePushNotifications = () => {
  const { push, state: auth } = useAuth()
  const userId = auth.kind === 'signed-in' ? auth.user.id : undefined
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [failure, setFailure] = useState<PushFailure>()
  const [busy, setBusy] = useState(false)

  // Read again whenever the permission may have changed, so `blocked` turns back into `off` once the user allows it.
  const [reads, setReads] = useState(0)
  useEffect(() => {
    let current = true
    const read = () => push.state().then((next) => current && setState(next))
    read()
    const stop = typeof window === 'undefined' ? undefined : watchNotificationPermission(read)
    return () => {
      current = false
      stop?.()
    }
  }, [push, userId, reads])
  const refresh = useCallback(() => setReads((count) => count + 1), [])

  const { turnOn, turnOff } = useMemo(
    () =>
      pushSwitch(push, (change) => {
        if (change.state) setState(change.state)
        if ('failure' in change) setFailure(change.failure)
        if (change.busy !== undefined) setBusy(change.busy)
      }),
    [push],
  )

  return { state, inApp: push.inApp, busy, failure, turnOn, turnOff, refresh }
}
