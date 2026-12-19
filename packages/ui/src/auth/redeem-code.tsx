import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AuthError } from '@protobase/client'
import { goTarget } from '@protobase/schema/internal'
import { useRouter } from '../app/router'
import { useAuth } from './auth-provider'
import { text } from './messages'

// A one-time code in the address that signs someone in, as the app's shell declares (`signIn.redeem`): before sign-in the
// page takes it out of the address, trades it with the app's function and goes where the answer says. Only this page
// spends it, never a link preview. Someone signed in has nothing to trade, so the code only leaves the address.

type Redeeming = { state: 'idle' } | { state: 'sending' } | { state: 'failed'; message: string }

/** Around what the sign-in gate shows: redeems a code the address holds, and says so while it does. */
export const RedeemCode = ({ children }: { children: ReactNode }) => {
  const { state, signInOptions, redeem } = useAuth()
  const { path, params, basePath, navigate } = useRouter()
  const [redeeming, setRedeeming] = useState<Redeeming>({ state: 'idle' })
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
    if (!signedOut || sent.current || code === '') return
    sent.current = true
    setRedeeming({ state: 'sending' })
    void redeem(found.path, code, `${basePath}${at}`).then(
      (url) => {
        const target = goTarget(url)
        if (!target) throw new Error(`The app answered "${url}" for a sign-in link, which is neither an https: URL nor a path of the app`)
        window.location.replace('url' in target ? target.url : target.path)
      },
      (error: unknown) => {
        if (!(error instanceof AuthError)) throw error
        setRedeeming({ state: 'failed', message: error.message })
      },
    )
  }, [found, settled, signedOut, params, path, basePath, navigate, redeem])

  if (redeeming.state === 'sending' || (found && signedOut)) {
    return (
      <p role="status" className="p-6 text-center text-body text-muted-foreground">
        {text('redeeming')}
      </p>
    )
  }
  if (redeeming.state === 'failed') {
    return (
      <>
        <p role="alert" className="px-4 pt-6 text-center text-body font-medium text-danger-text">
          {text('redeemFailed', { message: redeeming.message })}
        </p>
        {children}
      </>
    )
  }
  return children
}
