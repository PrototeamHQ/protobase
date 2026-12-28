import type { ReactNode } from 'react'
import { AuthLayout } from '../auth/auth-layout'
import { text as authText } from '../auth/messages'
import { Button } from '../primitives/button'
import { text } from './messages'

export type PasskeyStepProps = {
  title: string
  description: string
  /** Asks the browser for a passkey, of the app's passkey domain or of `domain`. */
  onPasskey: (domain?: string) => void
  /** The domains people's passkeys were made for, the one new passkeys are made for first (see `SignInForm`). */
  domains?: string[]
  busy?: boolean
  error?: string
  /** What the step ends on, such as the way to use a code instead. */
  children?: ReactNode
}

/** Authorizing a device with a passkey: the browser asks which one. */
export const PasskeyStep = ({ title, description, onPasskey, domains = [], busy, error, children }: PasskeyStepProps) => (
  <AuthLayout title={title} description={description}>
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">{text('passkeyInstruction')}</p>
      {error && (
        <p role="alert" className="text-body font-medium text-danger-text">
          {error}
        </p>
      )}
      <Button variant="primary" loading={busy} onClick={() => onPasskey()} className="min-h-10">
        {text('authorize')}
      </Button>
      {domains.slice(1).map((domain) => (
        <Button key={domain} variant="ghost" size="sm" disabled={busy} onClick={() => onPasskey(domain)} className="w-full">
          {authText('passkeyFor', { domain })}
        </Button>
      ))}
    </div>
    {children}
  </AuthLayout>
)
