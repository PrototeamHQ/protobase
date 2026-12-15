import { useState } from 'react'
import type { CurrentOrganization, OrganizationRole } from '@protobase/client'
import { useAuth } from '../auth/auth-provider'
import { InviteManyForm } from '../invitations/invite-many-form'
import { refusalReason } from '../invitations/refusal-reason'
import { AppRolesPicker } from './app-roles-picker'
import { assignableOrganizationRoles } from './members-page'
import { grantableRoles, organizationRoleLabel } from './organization-paths'
import { startingAppRoles } from './starting-app-roles'
import { useOrganizationText } from './organization-word'

/**
 * Inviting several addresses to the organization one works in, with one organization role and the app roles to give,
 * which start as the app's `invitationAppRoles` and go back to them after each send. For the invitations page and the
 * sidebar's "Invite people".
 */
export const OrganizationInviteForm = ({ current, onSent }: { current: CurrentOrganization; onSent?: () => void }) => {
  const { session, organizations } = useAuth()
  const t = useOrganizationText()
  const roles = organizations?.roles ?? []
  const grantable = grantableRoles(roles, current)
  const starting = startingAppRoles(organizations?.invitationAppRoles, grantable)
  const [role, setRole] = useState<OrganizationRole>('member')
  // The starting roles until the inviter changes them, so they follow the app's settings as those load
  const [chosen, setChosen] = useState<string[]>()
  const appRoles = chosen ?? starting
  const invite = async (emails: string[]) => {
    const sent = await session.organizations.inviteMany(current.organization!.id, { emails, role, appRoles })
    setChosen(undefined)
    onSent?.()
    return {
      invited: sent.invited.map(({ invitation, link }) => ({ email: invitation.email, ...(link && { link }) })),
      failed: sent.failed.map((refused) => ({ email: refused.email, message: refusalReason(refused) })),
    }
  }
  return (
    <InviteManyForm
      onInvite={invite}
      beside={
        <select aria-label={t('organizationRole')} value={role} onChange={(event) => setRole(event.target.value as OrganizationRole)} className="h-8 rounded-md border border-border-strong bg-background px-2">
          {assignableOrganizationRoles(current).map((option) => <option key={option} value={option}>{organizationRoleLabel(option)}</option>)}
        </select>
      }
    >
      <AppRolesPicker roles={roles.filter((candidate) => candidate.membership)} selected={appRoles} grantable={grantable} onChange={setChosen} />
    </InviteManyForm>
  )
}
