import { useEffect, useState, type ReactNode } from 'react'
import { AuthError } from '@protobase/client'
import { goTarget } from '@protobase/schema/internal'
import { useRouter } from '../app/router'
import { useAuth } from './auth-provider'
import { text } from './messages'

// A one-time code in the address that signs someone in, as the app's shell declares (`signIn.redeem`): before sign-in the
// page takes it out of the address, trades it with the app's function and goes where the answer says. Only this page
// spends it, never a link preview. Someone signed in has nothing to trade, so the code only leaves the address, and is
// forgotten: it is kept only while the session shown is the start cache's, which the server has yet to answer for, and
// traded only when the server finds that session ended, never once the person signs out of it or the check fails.

type Redeeming = { state: 'idle' } | { state: 'sending' } | { state: 'failed'; message: string }

/** Around what the sign-in gate shows: redeems a code the address holds, and says so while it does. */
export const RedeemCode = ({ children }: { children: ReactNode }) => {
  const { state, cachedSession, signInOptions, redeem } = useAuth()
  const { path, params, basePath, navigate } = useRouter()
  const [redeeming, setRedeeming] = useState<Redeeming>({ state: 'idle' })
  // The code once taken out of the address; `waits` for the server's word on the session the start cache still shows
  const [pending, setPending] = useState<{ path: string; code: string; at: string; waits: boolean }>()
  const found = (signInOptions.redeem ?? []).find((entry) => params.has(entry.param))
  const settled = state.kind !== 'loading'
  const signedOut = state.kind === 'signed-out' || state.kind === 'visitor'
  const waits = cachedSession === 'unchecked'
  const dropped = pending?.waits === true && cachedSession === 'settled'

  useEffect(() => {
    if (!found || !settled) return
    const code = params.get(found.param) ?? ''
    const kept = new URLSearchParams(params)
    kept.delete(found.param)
    const at = kept.size > 0 ? `${path}?${kept}` : path
    navigate(at, { replace: true })
    if (code !== '' && (signedOut || waits)) setPending({ path: found.path, code, at, waits })
  }, [found, settled, params, path, navigate, signedOut, waits])

  // Only a session the server found ended leaves something to trade, now or once the person signs out
  useEffect(() => {
    if (dropped) setPending(undefined)
  }, [dropped])

  // What went wrong with a trade is over once the person signed in another way
  useEffect(() => {
    if (state.kind === 'signed-in') setRedeeming({ state: 'idle' })
  }, [state.kind])

  useEffect(() => {
    if (!pending || !signedOut || dropped) return
    setPending(undefined)
    setRedeeming({ state: 'sending' })
    void redeem(pending.path, pending.code, `${basePath}${pending.at}`).then(
      (url) => {
        const target = goTarget(url)
        // An answer that is no https: URL nor a path of the app goes nowhere, and says so
        if (!target) return setRedeeming({ state: 'failed', message: text('redeemNowhere') })
        window.location.replace('url' in target ? target.url : target.path)
      },
      (error: unknown) => {
        if (error instanceof AuthError) return setRedeeming({ state: 'failed', message: text('redeemRefused') })
        // No answer, or one that is no JSON, such as a proxy's error page: the page says so instead of waiting for good
        if (error instanceof TypeError || error instanceof SyntaxError) return setRedeeming({ state: 'failed', message: text('redeemNoAnswer') })
        setRedeeming({ state: 'failed', message: text('redeemRefused') })
        throw error
      },
    )
  }, [pending, signedOut, dropped, basePath, redeem])

  if (redeeming.state === 'sending' || ((found || (pending && !dropped)) && signedOut && redeeming.state === 'idle')) {
    return (
      <p role="status" className="p-6 text-center text-body text-muted-foreground">
        {text('redeeming')}
      </p>
    )
  }
  if (redeeming.state === 'failed' && signedOut) {
    return (
      <>
        <p role="alert" className="px-4 pt-6 text-center text-body font-medium text-danger-text">
          {redeeming.message}
        </p>
        {children}
      </>
    )
  }
  return children
}
