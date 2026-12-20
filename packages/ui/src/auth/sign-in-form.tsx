import { KeyRound, Mail } from 'lucide-react'
import { Fragment, useRef, useState, type ReactNode } from 'react'
import type { SignInMethod } from '@protobase/client'
import { Button, buttonClass } from '../primitives/button'
import { Input } from '../primitives/input'
import { RouteLink, type RouteTarget } from '../primitives/route-link'
import { brandName } from '../app-shell/app-mark'
import { AuthLayout } from './auth-layout'
import { NoticeText } from './notice-text'
import { ProviderIcon } from './provider-icon'
import { RunsOnNote } from './runs-on-note'
import { text } from './messages'

export type SignInFormProps = {
  /** Called with the email and password; the page shows `error` when it fails. */
  onSubmit: (email: string, password: string) => void
  busy?: boolean
  error?: string
  workspace?: string
  /** Shown above the form, for example after a password reset. */
  notice?: string
  /** What the app's shell has the form come filled in with, such as a demo app's shared account; what someone types replaces it. */
  prefill?: { email?: string; password?: string }
  /** The app's lines above the form, each with links under it as buttons, such as a demo app's "sign in with the account filled in". */
  notices?: ReadonlyArray<{ text: string; links?: ReadonlyArray<{ label: string; href?: string; action?: string }>; place?: 'bar' }>
  /** Draws a notice's button that runs one of the shell's actions, by its name; such a button is left out without it. */
  actionButton?: (action: string, label: string) => ReactNode
  /** The ways to sign in the server offers; default a password only. */
  methods?: SignInMethod[]
  /**
   * What the form leads with when `methods` has both `password` and `emailCode`: the password, with emailing a code
   * below it (the default); or `emailCode`, the address and "Email me a sign-in code", with the password behind "Use a
   * password".
   */
  first?: 'password' | 'emailCode'
  /** Emails a sign-in code to the address; offered when `methods` has `emailCode`. */
  onSendCode?: (email: string) => void
  /** Signs in with a passkey, of the app's passkey domain or of `domain`; offered when `methods` has `passkey`. */
  onPasskey?: (domain?: string) => void
  /**
   * The domains people's passkeys were made for, when more than one, the one new passkeys are made for first: each of
   * the others is offered too, since the browser asks for the passkeys of one domain at a time.
   */
  passkeyDomains?: string[]
  /** The page that emails a reset link; without it there is no "Forgot password?" link. */
  forgotPassword?: RouteTarget
  /** The sign-in providers, each offered as "Continue with {name}". */
  providers?: Array<{ id: string; name: string }>
  /** Starts sign-in with one of `providers`. */
  onContinueWith?: (provider: string) => void
  /** The page that makes an account; without it there is no "Create an account" link. */
  signUp?: RouteTarget
  /** Goes back to browsing without signing in; without it there is no such link. */
  onBrowse?: () => void
  /** The app's name, which the title names: "Sign in to Shop & Co"; default Protobase's. */
  appName?: string
  /** The page ends on the "Runs on Protobase" note, when the host turns it on. */
  runsOnNote?: boolean
}

const Divider = () => (
  <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
    <span className="h-px flex-1 bg-border" />
    {text('or')}
    <span className="h-px flex-1 bg-border" />
  </div>
)

export const SignInForm = ({ onSubmit, busy, error, workspace, notice, prefill, notices = [], actionButton, methods = ['password'], first = 'password', onSendCode, onPasskey, passkeyDomains = [], forgotPassword, providers = [], onContinueWith, signUp, onBrowse, appName, runsOnNote = false }: SignInFormProps) => {
  const [email, setEmail] = useState(prefill?.email ?? '')
  const [password, setPassword] = useState(prefill?.password ?? '')
  const [passwordChosen, setPasswordChosen] = useState(false)
  const emailInput = useRef<HTMLInputElement>(null)
  const withPassword = methods.includes('password')
  const withCode = methods.includes('emailCode') && onSendCode !== undefined
  const withPasskey = methods.includes('passkey') && onPasskey !== undefined
  const offered = onContinueWith ? providers : []
  const leadsWithCode = first === 'emailCode' && withPassword && withCode && !passwordChosen
  const asksPassword = withPassword && !leadsWithCode

  // The code button sits in the password form, which also wants a password; it asks only for the address.
  const sendCode = () => {
    if (!emailInput.current?.reportValidity()) return
    onSendCode?.(email.trim())
  }

  // A notice's buttons: an action of the shell's, or a link that opens in a new tab
  const noticeLinks = (links: (typeof notices)[number]['links']) =>
    links && links.length > 0 && (
      <span className="flex flex-wrap gap-2">
        {links.map((link) =>
          link.action !== undefined ? (
            <Fragment key={`action:${link.action}`}>{actionButton?.(link.action, link.label)}</Fragment>
          ) : (
            <a key={link.href} href={link.href} target="_blank" rel="noreferrer" className={buttonClass({ size: 'sm' })}>
              {link.label}
            </a>
          ),
        )}
      </span>
    )
  // A notice placed in a bar sits across the top of the page, its buttons beside its text
  const bars = notices.filter((line) => line.place === 'bar')
  const bar = bars.length > 0 && (
    <div className="w-full">
      {bars.map((line, index) => (
        <div key={index} role="note" className="flex flex-col gap-2 border-b bg-muted px-4 py-2 text-body sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <NoticeText text={line.text} />
          </div>
          {noticeLinks(line.links)}
        </div>
      ))}
    </div>
  )
  return (
    <AuthLayout bar={bar} title={text('signInTitle', { name: appName ?? brandName })} description={workspace} appName={appName} footer={runsOnNote && <RunsOnNote />}>
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-3 py-2 text-body font-medium text-success-text">
          {notice}
        </p>
      )}
      {notices.filter((line) => line.place !== 'bar').map((line, index) => (
        <div key={index} role="note" className="mb-4 flex flex-col gap-2 rounded-md bg-muted px-3 py-2 text-body">
          <NoticeText text={line.text} />
          {noticeLinks(line.links)}
        </div>
      ))}
      {(offered.length > 0 || withPasskey) && (
        <>
          <div className="flex flex-col gap-2">
            {offered.map((provider) => (
              <Button key={provider.id} onClick={() => onContinueWith?.(provider.id)} disabled={busy} className="min-h-10 w-full">
                <ProviderIcon id={provider.id} />
                {text('continueWith', { name: provider.name })}
              </Button>
            ))}
            {withPasskey && (
              <Button onClick={() => onPasskey?.()} disabled={busy} className="min-h-10 w-full">
                <KeyRound className="size-4" />
                {text('signInWithPasskey')}
              </Button>
            )}
            {withPasskey &&
              passkeyDomains.slice(1).map((domain) => (
                <Button key={domain} variant="ghost" size="sm" onClick={() => onPasskey?.(domain)} disabled={busy} className="w-full">
                  {text('passkeyFor', { domain })}
                </Button>
              ))}
          </div>
          {withPassword || withCode ? (
            <Divider />
          ) : (
            error && (
              <p role="alert" className="mt-4 text-body font-medium text-danger-text">
                {error}
              </p>
            )
          )}
        </>
      )}
      {(withPassword || withCode) && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (asksPassword) onSubmit(email.trim(), password)
            else sendCode()
          }}
        >
          <label className="flex flex-col gap-1.5 font-medium">
            {text('email')}
            <Input ref={emailInput} type="email" name="email" autoComplete="username webauthn" required autoFocus value={email} invalid={Boolean(error)} onChange={(event) => setEmail(event.target.value)} className="min-h-6" />
          </label>
          {asksPassword && (
            <label className="flex flex-col gap-1.5 font-medium">
              {text('password')}
              <Input type="password" name="password" autoComplete="current-password" required value={password} invalid={Boolean(error)} onChange={(event) => setPassword(event.target.value)} className="min-h-6" />
            </label>
          )}
          {error && (
            <p role="alert" className="text-body font-medium text-danger-text">
              {error}
            </p>
          )}
          {asksPassword && (
            <Button variant="primary" type="submit" loading={busy} className="min-h-10">
              {text('signIn')}
            </Button>
          )}
          {withCode && (
            <Button variant={asksPassword ? 'secondary' : 'primary'} type={asksPassword ? 'button' : 'submit'} onClick={asksPassword ? sendCode : undefined} loading={busy && !asksPassword} disabled={busy} className="min-h-10">
              <Mail className="size-4" />
              {text('emailSignInCode')}
            </Button>
          )}
          {leadsWithCode && (
            <Button variant="ghost" onClick={() => setPasswordChosen(true)} disabled={busy} className="min-h-10">
              {text('usePassword')}
            </Button>
          )}
          {asksPassword && forgotPassword && (
            <RouteLink to={forgotPassword} className="self-center font-medium text-primary-text hover:underline">
              {text('forgotPassword')}
            </RouteLink>
          )}
        </form>
      )}
      {signUp && (
        <p className="mt-4 text-center text-muted-foreground">
          {text('newHere')}{' '}
          <RouteLink to={signUp} className="font-medium text-primary-text hover:underline">
            {text('createAnAccount')}
          </RouteLink>
        </p>
      )}
      {onBrowse && (
        <button type="button" onClick={onBrowse} className="mt-4 w-full text-center font-medium text-muted-foreground hover:text-foreground hover:underline">
          {text('browse')}
        </button>
      )}
    </AuthLayout>
  )
}
