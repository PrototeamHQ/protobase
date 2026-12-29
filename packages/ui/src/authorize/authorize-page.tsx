import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AuthError, NetworkError, type AuthorizeAnswer, type AuthorizeLink } from '@protobase/client'
import { authorizeRoute, signInPath } from '@protobase/schema'
import { useRouter } from '../app/router'
import { AuthLayout } from '../auth/auth-layout'
import { authMessage, unreachableMessage } from '../auth/auth-messages'
import { useAuth } from '../auth/auth-provider'
import { TwoFactorForm } from '../auth/two-factor-form'
import { clientName } from '../connect/client-name'
import { isFramed as isFramedWindow } from '../connect/interaction-guard'
import { Button, buttonClass } from '../primitives/button'
import { RouteLink } from '../primitives/route-link'
import { Spinner } from '../primitives/spinner'
import { forgetAuthorizeSecret, keepAuthorizeSecret, noteCodeSent, takeAuthorizeSecret, wasCodeSent } from './authorize-secret'
import { durationText, text } from './messages'
import { PasskeyStep } from './passkey-step'
import { RoleStep } from './role-step'

type State = { kind: 'loading' } | { kind: 'open'; link: AuthorizeLink } | { kind: 'done'; device: string } | { kind: 'ended' } | { kind: 'failed'; message: string }

const Notice = ({ title, children }: { title: string; children: ReactNode }) => (
  <AuthLayout title={title}>
    <div className="flex flex-col gap-4 text-muted-foreground">{children}</div>
  </AuthLayout>
)

// The link in the address, also when one opens in this tab: only the fragment changes then. A new object each time, so
// the same link opened again is read again.
const useAuthorizeLink = () => {
  const [opened, setOpened] = useState(() => ({ secret: takeAuthorizeSecret() }))
  const open = useCallback((secret: string | undefined) => setOpened({ secret }), [])
  useEffect(() => {
    const changed = () => {
      if (window.location.hash) open(takeAuthorizeSecret())
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [open])
  return { opened, open }
}

/**
 * `/-/authorize`: someone lets a device, such as a chatbot, use the app as them for as long as the app allows, from the
 * link its provider gave them. It asks what the app asks of them, a code, their passkey or the role, or sends them to
 * sign in or set it up first and back. It signs only the device in, never this browser. Alone on the page, as the
 * sign-in pages are; inside another page's frame it calls nothing.
 */
export const AuthorizePage = ({ isFramed = isFramedWindow }: { isFramed?: () => boolean }) => {
  const [framed] = useState(isFramed)
  if (!framed) return <Authorize />
  return (
    <Notice title={text('framedTitle')}>
      <a href={window.location.href} target="_blank" rel="noopener" className="underline underline-offset-2">
        {text('openOnItsOwn')}
      </a>
    </Notice>
  )
}

const Authorize = () => {
  const { session, identity, passkeyDomains, signOut } = useAuth()
  const { basePath, navigate } = useRouter()
  const { opened, open } = useAuthorizeLink()
  const { secret } = opened
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [codeSent, setCodeSent] = useState(false)
  const [passkeyChosen, setPasskeyChosen] = useState(false)
  // The one step under way. Another, such as emailing a code while one is checked, waits for its end, and once the page
  // is left or another link opens, its answer changes nothing.
  const running = useRef<object>(undefined)

  const fail = useCallback((failure: unknown, shown: boolean) => {
    if (!(failure instanceof AuthError || failure instanceof NetworkError)) throw failure
    if (failure instanceof AuthError && failure.code === 'AUTHORIZE_LINK_ENDED') {
      forgetAuthorizeSecret()
      setState({ kind: 'ended' })
      return
    }
    const message = failure instanceof AuthError ? authMessage(failure) : unreachableMessage()
    if (shown) setError(message)
    else setState({ kind: 'failed', message })
  }, [])

  useEffect(() => {
    const { secret } = opened
    let current = true
    setBusy(false)
    setError(undefined)
    setCodeSent(secret !== undefined && wasCodeSent(secret))
    setPasskeyChosen(false)
    if (!secret) {
      setState({ kind: 'ended' })
      return
    }
    setState({ kind: 'loading' })
    session.authorizeDevice.open(secret).then(
      (link) => current && setState({ kind: 'open', link }),
      (failure: unknown) => current && fail(failure, false),
    )
    return () => {
      current = false
      running.current = undefined
    }
  }, [session, opened, fail])

  if (state.kind === 'loading') {
    return (
      <div className="flex min-h-full w-full items-center justify-center gap-2 text-muted-foreground">
        <Spinner /> {text('loading')}
      </div>
    )
  }
  if (state.kind === 'ended') return <Notice title={text('endedTitle')}>{text('ended')}</Notice>
  if (state.kind === 'done') return <Notice title={text('doneTitle', { device: state.device })}>{text('done')}</Notice>
  if (state.kind === 'failed') {
    return (
      <Notice title={text('failedTitle')}>
        <p role="alert">{state.message}</p>
        <Button onClick={() => open(secret)}>{text('tryAgain')}</Button>
      </Notice>
    )
  }

  const { link } = state
  const device = clientName(link.device) ?? text('device')
  const frame = {
    title: text('title', { device, duration: durationText(link.seconds) }),
    description: text(identity.appName ? 'description' : 'descriptionUnnamed', { device, app: identity.appName ?? '' }),
  }

  const attempt = async (step: () => Promise<AuthorizeAnswer | void>, onDone?: () => void) => {
    if (running.current) return
    const mine = {}
    running.current = mine
    setBusy(true)
    setError(undefined)
    try {
      const answer = await step()
      if (running.current !== mine) return
      onDone?.()
      if (answer?.authorized) {
        forgetAuthorizeSecret()
        setState({ kind: 'done', device })
      } else if (answer) {
        keepAuthorizeSecret(answer.secret)
        open(answer.secret)
      }
    } catch (failure) {
      if (running.current === mine) fail(failure, true)
    } finally {
      if (running.current === mine) {
        running.current = undefined
        setBusy(false)
      }
    }
  }

  const signIn = { href: `${basePath}${signInPath({ next: authorizeRoute })}`, onFollow: () => navigate(signInPath({ next: authorizeRoute })) }
  const signInAsPerson = () => attempt(async () => {
    await signOut()
    signIn.onFollow()
  })

  if (link.step === 'role') return <RoleStep {...frame} roles={link.roles} active={link.active} busy={busy} error={error} onChoose={(role) => void attempt(() => session.authorizeDevice.chooseRole(secret!, role))} />
  if (link.step === 'prove') {
    const { codes } = link
    if (codes.length === 0 || passkeyChosen) {
      return (
        <PasskeyStep {...frame} domains={passkeyDomains} busy={busy} error={error} onPasskey={(domain) => void attempt(() => session.authorizeDevice.verifyPasskey(secret!, domain))}>
          {codes.length > 0 && (
            <div className="mt-4 flex flex-col items-center border-t pt-4">
              <button type="button" onClick={() => { setPasskeyChosen(false); setError(undefined) }} className="font-medium text-primary-text hover:underline">
                {text('useCode')}
              </button>
            </div>
          )}
        </PasskeyStep>
      )
    }
    return (
      <TwoFactorForm
        key={secret}
        {...frame}
        methods={codes}
        submitLabel={text('authorize')}
        emailIntro={text('emailIntro')}
        busy={busy}
        error={error}
        codeSent={codeSent}
        {...(link.passkey && { onPasskey: () => { setPasskeyChosen(true); setError(undefined) } })}
        onVerify={({ method, code }) => void attempt(() => session.authorizeDevice.verifyCode(secret!, { method, code }))}
        onSendCode={() => void attempt(() => session.authorizeDevice.sendCode(secret!), () => {
          noteCodeSent(secret!)
          setCodeSent(true)
        })}
      />
    )
  }
  return (
    <AuthLayout {...frame}>
      <div className="flex flex-col gap-4">
        <p className="text-muted-foreground">{text(link.step === 'set-up' ? 'setUpFirst' : link.other ? 'otherPerson' : 'signInFirst')}</p>
        {error && (
          <p role="alert" className="text-body font-medium text-danger-text">
            {error}
          </p>
        )}
        {link.step === 'sign-in' && link.other ? (
          <Button variant="primary" loading={busy} onClick={() => void signInAsPerson()} className="min-h-10">
            {text('signInAsOther')}
          </Button>
        ) : (
          <RouteLink to={signIn} className={`${buttonClass({ variant: 'primary' })} min-h-10`}>
            {text(link.step === 'set-up' ? 'setUp' : 'signIn')}
          </RouteLink>
        )}
      </div>
    </AuthLayout>
  )
}
