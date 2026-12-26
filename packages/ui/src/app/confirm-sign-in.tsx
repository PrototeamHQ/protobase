import { useMutation, useQuery } from '@tanstack/react-query'
import { emailCodeMinutes } from '@protobase/schema/internal'
import { useState, type ReactNode } from 'react'
import { useOptionalAuth } from '../auth/auth-provider'
import { Button } from '../primitives/button'
import { Input } from '../primitives/input'
import { OtpInput } from '../primitives/otp-input'
import { text } from './confirm-sign-in-messages'
import type { StepUpWords } from '@protobase/layout'

export type ConfirmSignInProps = {
  /** How recent the strong sign-in must be, as the refusal says. */
  minutes: number
  /** Prove this device's pending second step in the current signed-in session. */
  deviceChallenge?: string
  /** What asked for it: showing a value (the default), an account change, or what follows it on the page. */
  purpose?: 'show' | 'change' | 'following'
  /** Offer the account's password as well: only adding a first passkey takes it, and only for that change. */
  withPassword?: boolean
  /** Called once the person confirmed, to ask again. */
  onConfirmed: () => void
  /** The app's own words for its title and the line under it, in place of "Confirm it's you" and why. */
  title?: string
  why?: string
  /** The app's own words for what it asks with and its refusals, each in place of Protobase's (see `StepUpWords`). */
  words?: StepUpWords
} & StepUpLook

/**
 * How the confirmation is drawn: `look` `line` as one plain line, its title alone, rather than a named box with a why line;
 * `resend` `first` puts Send another right after "code sent", before the code; `byEmail` `false` offers no emailed
 * confirmation code, so an account without a passkey or an authenticator is asked nothing, and `always` offers an account
 * with two-step sign-in its emailed code, where the app sends mail, even when it has an authenticator app; `rereadMs` reads the account's ways to
 * confirm again that often.
 */
export type StepUpLook = { look?: 'line'; resend?: 'first'; byEmail?: false | 'always'; rereadMs?: number }

/**
 * Asks the person to confirm it's them, after the server refused something that needs a recent strong sign-in
 * (`strong-sign-in-required`, or `STRONG_SIGN_IN_REQUIRED` for an account change). It offers only what the account has:
 * a passkey signs the browser in anew, and a code from the authenticator app confirms the session it has. An account
 * with an emailed second step confirms with that code, and one with neither a passkey nor a second step with a
 * confirmation code emailed on request, or with its password when `withPassword` asks for it.
 */
export const ConfirmSignIn = ({ minutes, deviceChallenge, purpose = 'show', withPassword = false, onConfirmed, title, why, words = {}, look, resend, byEmail: emailing0, rereadMs }: ConfirmSignInProps) => {
  // The app's word where it gives one, `{minutes}` filled in, else Protobase's
  const say = (key: Exclude<keyof StepUpWords, 'passkeyRefused' | 'codeRefused' | 'authenticatorRefused' | 'emailedRefused' | 'emailing'>, values?: { minutes: number }) => words[key]?.replaceAll('{minutes}', String(values?.minutes ?? '')) ?? text(key, values)
  const auth = useOptionalAuth()
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [emailed, setEmailed] = useState('')
  const [sent, setSent] = useState(false)
  const methods = useQuery({ queryKey: ['account-sign-in-methods'], queryFn: () => auth!.session.account.signInMethods(), enabled: Boolean(auth), ...(rereadMs !== undefined && { refetchInterval: rereadMs }) })
  const passkey = useMutation({ mutationFn: () => auth!.signInWithPasskey(), onSuccess: onConfirmed })
  const verify = (method: 'otp' | 'totp', code: string) => deviceChallenge
    ? auth!.session.verifyTwoFactor({ method, code, deviceChallenge }).then(() => {})
    : auth!.verifyTwoFactor({ method, code })
  const authenticator = useMutation({ mutationFn: (entered: string) => verify('totp', entered), onSuccess: onConfirmed })
  const account = methods.data?.account
  // An account whose second step is an emailed code confirms with that; one with neither a passkey nor a second step
  // with a confirmation code emailed on request.
  // An emailed confirmation code only where the app does not leave it out; an emailed second step is the account's own,
  // and offered beside an authenticator app (`always`) only where the app sends mail, where it could not arrive otherwise
  const byEmail = !account ? undefined : account.twoFactor && (!account.authenticatorApp || (emailing0 === 'always' && methods.data?.mail)) ? 'second-step' : !deviceChallenge && emailing0 !== false && methods.data?.mail && account.passkeys === 0 && !account.twoFactor ? 'confirmation' : undefined
  const byPassword = withPassword && account !== undefined && account.password && account.passkeys === 0 && !account.twoFactor
  const passwordCheck = useMutation({ mutationFn: (entered: string) => auth!.session.account.confirmWithPassword(entered), onSuccess: onConfirmed })
  const emailCode = useMutation({
    mutationFn: async (entered: string) => {
      if (byEmail === 'second-step') await verify('otp', entered)
      else await auth!.session.account.confirmWithCode(entered)
    },
    onSuccess: onConfirmed,
  })
  // A new code ends the one before, and the wrong tries with it.
  const sendCode = useMutation({
    mutationFn: () => (byEmail === 'second-step' ? auth!.session.sendTwoFactorCode() : auth!.session.account.sendConfirmationCode()),
    onSuccess: () => {
      setSent(true)
      setEmailed('')
      emailCode.reset()
    },
  })
  const error = passkey.error ?? authenticator.error ?? passwordCheck.error ?? sendCode.error ?? emailCode.error ?? methods.error
  // A passkey or a code that did not work, in the app's words when it gives them
  const refusal = passkey.error ? words.passkeyRefused : authenticator.error ? (words.authenticatorRefused ?? words.codeRefused) : emailCode.error ? (words.emailedRefused ?? words.codeRefused) : undefined
  // The email buttons' text while they send, in the app's words when it gives them
  const emailing = words.emailing === undefined ? {} : { busyLabel: words.emailing }

  return (
    <Frame line={look === 'line'} title={title ?? text('confirmTitle')}>
      {look === 'line' ? <p>{title ?? text('confirmTitle')}</p> : <p className="font-medium">{title ?? text('confirmTitle')}</p>}
      {look !== 'line' && <p className="text-muted-foreground">{why ?? text(purpose === 'change' ? 'confirmWhyChange' : purpose === 'following' ? 'confirmWhyFollowing' : 'confirmWhy', { minutes })}</p>}
      {!deviceChallenge && account && account.passkeys > 0 && (
        <Button variant="primary" size="sm" className="self-start" loading={passkey.isPending} onClick={() => passkey.mutate()}>
          {say('usePasskey')}
        </Button>
      )}
      {account?.authenticatorApp && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            authenticator.mutate(code.trim())
          }}
        >
          <label className="flex flex-col gap-1.5">
            {say('authenticatorCode')}
            <OtpInput name="code" required value={code} invalid={authenticator.isError} onChange={setCode} onComplete={(entered) => authenticator.mutate(entered)} />
          </label>
          <Button type="submit" size="sm" loading={authenticator.isPending}>
            {say('confirm')}
          </Button>
        </form>
      )}
      {byPassword && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            passwordCheck.mutate(password)
          }}
        >
          <label className="flex flex-col gap-1.5">
            {text('password')}
            <Input type="password" name="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <Button type="submit" size="sm" loading={passwordCheck.isPending}>
            {say('confirm')}
          </Button>
        </form>
      )}
      {byEmail && !sent && (
        <Button variant="primary" size="sm" className="self-start" loading={sendCode.isPending} {...emailing} onClick={() => sendCode.mutate()}>
          {say('emailCode')}
        </Button>
      )}
      {byEmail && sent && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            emailCode.mutate(emailed.trim())
          }}
        >
          <p className="text-muted-foreground">
            {say('codeSent', { minutes: emailCodeMinutes })}
            {resend === 'first' && (
              <>
                {' '}
                <Button size="sm" variant="ghost" loading={sendCode.isPending} {...emailing} onClick={() => sendCode.mutate()}>
                  {say('emailNewCode')}
                </Button>
              </>
            )}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1.5">
              {say('emailedCode')}
              <OtpInput name="code" required value={emailed} invalid={emailCode.isError} onChange={setEmailed} onComplete={(entered) => emailCode.mutate(entered)} />
            </label>
            <Button type="submit" size="sm" loading={emailCode.isPending}>
              {say('confirm')}
            </Button>
            {resend !== 'first' && (
              <Button size="sm" variant="ghost" loading={sendCode.isPending} {...emailing} onClick={() => sendCode.mutate()}>
                {say('emailNewCode')}
              </Button>
            )}
          </div>
        </form>
      )}
      {account && account.passkeys === 0 && !account.authenticatorApp && byEmail === undefined && !byPassword && <p>{text('nothingToConfirmWith')}</p>}
      {error && (
        <p role="alert" className="font-medium text-danger-text">
          {refusal ?? error.message}
        </p>
      )}
    </Frame>
  )
}

// A named box of its own, or with `line` a plain run of lines in the place it is asked
const Frame = ({ line, title, children }: { line: boolean; title: string; children: ReactNode }) =>
  line ? <div className="mt-2 flex flex-col gap-2">{children}</div> : <section aria-label={title} className="mt-2 flex flex-col gap-2 rounded-md border border-border bg-surface p-3">{children}</section>
