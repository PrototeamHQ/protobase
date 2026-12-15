import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import type { CurrentOrganization } from '@protobase/client'
import type { NavGroup } from '../app-shell'
import { useAuth } from '../auth/auth-provider'
import { Button } from '../primitives/button'
import { ResponsiveDialog } from '../primitives/responsive-dialog'
import { text } from './messages'
import { OrganizationInviteForm } from './organization-invite-form'
import { invitationsPath, managesOrganization } from './organization-paths'

/** The id of the sidebar's "Invite people" entry. */
export const sidebarInviteId = 'invite-people'

/**
 * The sidebar's "Invite people" for the organization's owners and admins, when the app turns on
 * `auth.organizations.sidebarInvite`: a group of its own after the app's, and the dialog it opens. The entry links to
 * the invitations page, which a new tab opens; a plain click opens the invite form over the page instead, a modal on a
 * wide screen and a sheet on a phone. Without the switch, or for anyone else, no group.
 */
export const useSidebarInvite = (basePath: string, current: CurrentOrganization | undefined) => {
  const { organizations } = useAuth()
  const [open, setOpen] = useState(false)
  if (!organizations?.sidebarInvite || !current?.organization || !managesOrganization(current)) return { groups: [], dialog: null }
  const label = text('invitePeople')
  const group: NavGroup = { label: '', items: [{ id: sidebarInviteId, label, icon: UserPlus, href: `${basePath}${invitationsPath}`, onOpen: () => setOpen(true) }] }
  const dialog = (
    <ResponsiveDialog title={label} description={text('inviteDescription')} open={open} onClose={() => setOpen(false)} actions={<Button onClick={() => setOpen(false)}>{text('close')}</Button>}>
      <OrganizationInviteForm current={current} />
    </ResponsiveDialog>
  )
  return { groups: [group], dialog }
}
