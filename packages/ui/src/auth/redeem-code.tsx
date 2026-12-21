import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AuthError } from '@protobase/client'
import { goTarget } from '@protobase/schema/internal'
import { useRouter } from '../app/router'
import { useAuth } from './auth-provider'
import { text } from './messages'

// A one-time code in the address that signs someone in, as the app's shell declares (`signIn.redeem`): before sign-in the
// page takes it out of the address, trades it with the app's function and goes where the answer says. Only this page
// spends it, never a link preview. Someone signed in has nothing to trade, so the code only leaves the address, and is
// forgotten: it is kept only while the session shown is the start cache's, which the sign-in check has yet to confirm.

type Redeeming = { state: 'idle' } | { state: 'sending' } | { state: 'failed'; message: string }

/** Around what the sign-in gate shows: redeems a code the address holds, and says so while it does. */
export const RedeemCode = ({ children }: { children: ReactNode }) => {
  const { state, signInOptions, redeem } = useAuth()
  // The state the page opened with: a signed-in one here is the start cache's, unconfirmed until the check sets another
  const [opened] = useState(state)
  const unconfirmed = state === opened && state.kind === 'signed-in'
  const { path, params, basePath, navigate } = useRouter()
  const [redeeming, setRedeeming] = useState<Redeeming>({ state: 'idle' })
  // The code once taken out of the address, kept until the sign-in check says no one is signed in, so a session the start
  // cache still shows, which the check then finds ended, does not lose it
  const [pending, setPending] = useState<{ path: string; code: string; at: string }>()
  const sent = useRef(false)
  const found = (signInOptions.redeem ?? []).find((entry) => params.has(entry.param))
  const settled = state.kind !== 'loading'
  const signedOut = state.kind === 'signed-out' || state.kind === 'visitor'

  useEffect(() => {
    if (!found || !settled) return
    const code = params.get(found.param) ?? ''
    const kept = new URLSearchParams(params)
    kept.delete(found.param)
    const at = kept.size > 0 ? `${path}?${kept}` : path
    navigate(at, { replace: true })
    if (code !== '' && (signedOut || unconfirmed)) setPending({ path: found.path, code, at })
  }, [found, settled, params, path, navigate, signedOut, unconfirmed])

  // A session the check confirms has nothing to trade, now or once the person signs out
  useEffect(() => {
    if (pending && !signedOut && !unconfirmed && !sent.current) setPending(undefined)
  }, [pending, signedOut, unconfirmed])

  useEffect(() => {
    if (!pending || !signedOut || sent.current) return
    sent.current = true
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
  }, [pending, signedOut, basePath, redeem])

  if (redeeming.state === 'sending' || ((found || pending) && signedOut && redeeming.state === 'idle')) {
    return (
      <p role="status" className="p-6 text-center text-body text-muted-foreground">
        {text('redeeming')}
      </p>
    )
  }
  // What went wrong shows on the sign-in page only, not over the app once the person signed in another way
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
