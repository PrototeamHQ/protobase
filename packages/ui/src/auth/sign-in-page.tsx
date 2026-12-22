import { useState } from 'react'
import { AuthError } from '@protobase/client'
import { authMessage, signInMessage } from './auth-messages'
import { useAuth } from './auth-provider'
import { useSignedOutNotices } from './signed-out-notices'
import { buttonProviders } from './provider-link'
import { SignInForm, type SignInFormProps } from './sign-in-form'

export { signInMessage }

export type SignInPageProps = Pick<SignInFormProps, 'workspace' | 'notice' | 'forgotPassword' | 'signUp' | 'onBrowse'> & {
  /** A sign-in code was emailed to `email`: the page for entering it is next. */
  onCodeSent: (email: string) => void
  /** Why the last sign-in did not go through, for example the provider's refusal. */
  error?: string
}

export const SignInPage = ({ workspace, notice, forgotPassword, signUp, onBrowse, onCodeSent, error: initialError }: SignInPageProps) => {
  const { identity, signInOptions, signIn, signInSocial, signInProviders, signInMethods, signInFirst, passkeyDomains, sendSignInCode, signInWithPasskey } = useAuth()
  // The page's frame draws the notices shown everywhere, as on every other page someone signed out sees
  const held = useSignedOutNotices()
  const notices = held?.notices.filter((line) => line.everywhere !== true) ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)

  const attempt = async (start: () => Promise<void>, message: (error: AuthError) => string) => {
    setBusy(true)
    setError(undefined)
    try {
      await start()
    } catch (failure) {
      if (!(failure instanceof AuthError)) throw failure
      setError(message(failure))
      setBusy(false)
    }
  }

  return (
    <SignInForm
      busy={busy}
      error={error}
      workspace={workspace}
      notice={notice}
      {...(signInOptions.prefill && { prefill: signInOptions.prefill })}
      {...(notices.length > 0 && { notices })}
      {...(held && { actionButton: held.actionButton })}
      methods={signInMethods}
      first={signInFirst}
      forgotPassword={forgotPassword}
      signUp={signUp}
      onBrowse={onBrowse}
      {...(identity.appName && { appName: identity.appName })}
      runsOnNote={identity.runsOnNote}
      providers={buttonProviders(signInProviders)}
      onContinueWith={(provider) => void attempt(() => signInSocial(provider), signInMessage)}
      passkeyDomains={passkeyDomains}
      onPasskey={(domain) => void attempt(() => signInWithPasskey(domain), authMessage)}
      onSendCode={(email) => void attempt(async () => {
        await sendSignInCode(email)
        onCodeSent(email)
      }, authMessage)}
      onSubmit={(email, password) => void attempt(() => signIn(email, password), signInMessage)}
    />
  )
}
