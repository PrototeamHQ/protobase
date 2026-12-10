import { useEffect, useRef, useState } from 'react'
import { reportError } from '../../app/error-reporting'
import { pageKept } from '../../app/live-update/kept-page'
import type { NativeBridge } from '../../app/native-auth-fetch'
import { useRouter } from '../../app/router'
import { useAuth } from '../../auth/auth-provider'
import { guarded } from '../../lib/guarded'
import { nativeTapGate } from './native-tap-gate'
import { nativeTapTarget, type NativeTapTarget } from './native-tap'
import { reloadTap } from './reload-tap'

/** Protobase's native plugin that opens a url in the app the phone opens links with, never in the WebView. */
const externalPlugin = 'ProtobaseExternal'

/**
 * Opens a tapped push's target: a page of the app through the router, or a url outside the app through
 * ProtobaseExternal. Never a navigation of the WebView, which Capacitor would load inside the app for another port of
 * its own host; without the plugin, an outside url opens nothing.
 */
export const openNativeTap = async (target: NativeTapTarget, { bridge, navigate }: { bridge: NativeBridge; navigate: (to: string) => void }) => {
  if (target.kind === 'in-app') return navigate(target.path)
  if (!bridge.isPluginAvailable(externalPlugin)) return
  await bridge.nativePromise(externalPlugin, 'open', { url: target.url })
}

/**
 * Listens for taps on a push in the iOS and Android app through the page's push provider, warm or from a cold start,
 * and opens each once the sign-in is known, for the user signed in then (`nativeTapTarget`). A tap that arrives while
 * the app reloads into a live update is opened by the page it reloads into (`reloadTap`). Renders nothing.
 */
export const NativePushTap = ({ nativeBridge, apiOrigin }: { nativeBridge: NativeBridge; apiOrigin: string }) => {
  const { state, push } = useAuth()
  const { navigate, basePath } = useRouter()
  const userId = state.kind === 'signed-in' ? state.user.id : undefined
  const open = useRef<(data: unknown) => void>(() => {})
  open.current = (data) => {
    const target = nativeTapTarget(data, { apiOrigin, userId, basePath })
    if (target) openNativeTap(target, { bridge: nativeBridge, navigate }).catch(reportError)
  }
  const [gate] = useState(() => nativeTapGate((data) => open.current(data)))
  const [carry] = useState(() => {
    const storage = guarded(() => window.sessionStorage, undefined)
    return storage && reloadTap({ storage, reloading: () => pageKept(storage) })
  })

  useEffect(() => gate.settle(state.kind !== 'loading'), [gate, state.kind, userId])

  useEffect(() => {
    const stop = push.taps((data) => (carry ? carry.receive(data, gate.tap) : gate.tap(data)))
    carry?.resume(gate.tap)
    return stop
  }, [push, gate, carry])

  return null
}
