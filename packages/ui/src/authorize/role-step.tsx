import { useState } from 'react'
import type { AuthorizeRoles } from '@protobase/client'
import { AuthLayout } from '../auth/auth-layout'
import { allowDelayMs, useArmedAfterFocus, useGuardedPress } from '../connect/interaction-guard'
import { Button } from '../primitives/button'
import { Choices } from '../primitives/choices'
import { text } from './messages'

export type RoleStepProps = AuthorizeRoles & {
  title: string
  description: string
  onChoose: (role: string) => void
  busy?: boolean
  error?: string
}

/**
 * The role a device works with, the one the person last worked with chosen. For someone signed in, Authorize is all it
 * takes, so it takes a click only once the page has been in front for a moment, as on the connect page.
 */
export const RoleStep = ({ title, description, roles, active, onChoose, busy = false, error }: RoleStepProps) => {
  const [role, setRole] = useState(active)
  const armed = useArmedAfterFocus(allowDelayMs)
  const authorize = useGuardedPress(armed && !busy, () => onChoose(role))
  return (
    <AuthLayout title={title} description={description}>
      <div className="flex flex-col gap-4">
        <Choices name="role" legend look="radio" label={text('role')} value={role} onChange={setRole} options={roles.map(({ name, label }) => ({ value: name, label }))} />
        {error && (
          <p role="alert" className="text-body font-medium text-danger-text">
            {error}
          </p>
        )}
        <Button variant="primary" loading={busy} disabled={!armed || busy} {...authorize} className="min-h-10">
          {text('authorize')}
        </Button>
      </div>
    </AuthLayout>
  )
}
