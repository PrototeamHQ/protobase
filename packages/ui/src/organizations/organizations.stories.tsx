import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession, type CurrentOrganization, type OrganizationMember, type RoleLabel } from '@protobase/client'
import { ProfileMenu } from '../app-shell/profile-menu'
import { Sidebar } from '../app-shell/sidebar'
import { AuthProvider, useAuth } from '../auth/auth-provider'
import { fakeApi } from '../app/testing/fake-api'
import { ApiProvider } from '../data/api-provider'
import { InvitationPage } from './invitation-page'
import { InvitationsPage } from './invitations-page'
import { MembersPage } from './members-page'
import { OrganizationsPage } from './organizations-page'
import { useSidebarInvite } from './sidebar-invite'

const meta = { title: 'Organizations', decorators: [(Story) => <div className="bg-surface"><Story /></div>] } satisfies Meta
export default meta

const roles: RoleLabel[] = [
  { name: 'admin', label: 'Superuser', membership: false, grants: [] },
  { name: 'support', label: 'Support', membership: true, grants: [] },
  { name: 'manager', label: 'Manager', membership: true, grants: ['accountant'] },
  { name: 'sales', label: 'Sales', membership: true, grants: [] },
  { name: 'accountant', label: 'Accountant', membership: true, grants: [] },
  { name: 'user', label: 'No global role', membership: false, grants: [] },
]

const acme = { id: 'org-acme', name: 'Acme', slug: 'acme', logo: null }

const members: OrganizationMember[] = [
  { id: 'm-bo', userId: 'u-bo', name: 'Bo Jansen', email: 'bo@acme.example', role: 'owner', appRoles: ['manager', 'sales', 'accountant'], createdAt: '2026-09-01T09:00:00.000Z' },
  { id: 'm-sanne', userId: 'u-sanne', name: 'Sanne de Vries', email: 'sanne@acme.example', role: 'admin', appRoles: ['sales'], createdAt: '2026-09-03T09:00:00.000Z' },
  { id: 'm-jan', userId: 'u-jan', name: 'Jan Smit', email: 'jan@ledger.example', role: 'member', appRoles: ['accountant'], createdAt: '2026-09-20T09:00:00.000Z' },
]

type Organizations = AuthSession['organizations']

/** A signed-in session of an app with organizations, its organization calls replaced by `organizations`. */
const sessionWith = (organizations: Partial<Organizations>): AuthSession => {
  const base = createStaticSession('story-token', { id: 'u-sanne', email: 'sanne@acme.example', name: 'Sanne de Vries', role: 'user' })
  return {
    ...base,
    status: async () => ({ ...(await base.status()), organizations: { create: 'everyone', roles } }),
    organizations: { ...base.organizations, ...organizations },
  }
}

// The members page reads its members as a query, as the app's pages do inside its query client
const WithSession = ({ session, children }: { session: AuthSession; children: ReactNode }) => {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [api] = useState(() => fakeApi({ resources: [], views: [], rows: {} }))
  return (
    <ApiProvider client={api.client} queryClient={client}>
      <AuthProvider session={session}>{children}</AuthProvider>
    </ApiProvider>
  )
}

// Sanne is an admin of Acme holding Sales; Manager would also let her give Accountant.
const sanneAsAdmin: CurrentOrganization = { organization: acme, role: 'admin', appRoles: ['sales'], memberId: 'm-sanne', globalRoles: [] }

type MembersArgs = { setAppRoles: Organizations['setAppRoles'] }

/** An admin holding only Sales: she can give and take Sales, and the other app roles show as they are. */
export const MembersWithLimitedRoles: StoryObj<MembersArgs> = {
  tags: ['play'],
  args: { setAppRoles: fn(async () => undefined) },
  render: (args) => (
    <WithSession session={sessionWith({ members: async () => members, setAppRoles: args.setAppRoles })}>
      <MembersPage current={sanneAsAdmin} />
    </WithSession>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Jan Smit')
    const jan = within(canvas.getByText('Jan Smit').closest('li')!)
    expect(jan.getByRole('checkbox', { name: 'Accountant' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(jan.getByRole('checkbox', { name: 'Accountant' }))
    expect(args.setAppRoles).not.toHaveBeenCalled()
    await userEvent.click(jan.getByRole('checkbox', { name: 'Sales' }))
    expect(args.setAppRoles).toHaveBeenCalledWith('m-jan', ['accountant', 'sales'])
    // Only an owner changes an owner
    const bo = within(canvas.getByText('Bo Jansen').closest('li')!)
    expect(bo.getByRole('combobox', { name: 'Organization role of Bo Jansen' })).toBeDisabled()
  },
}

/** With the app's presence: each member's online or away dot before their status; someone it leaves out shows none. */
export const MembersWithPresence: StoryObj = {
  tags: ['play'],
  render: () => (
    <WithSession session={sessionWith({ members: async () => members })}>
      <MembersPage current={sanneAsAdmin} statuses={[{ userId: 'u-bo', availability: 'busy', text: 'Having lunch', clearsAt: null }]} presence={{ 'u-bo': 'online', 'u-sanne': 'away' }} />
    </WithSession>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Jan Smit')
    const marks = (name: string) => within(canvas.getByText(name).closest('li')!).queryAllByRole('img').map((mark) => mark.getAttribute('aria-label'))
    expect(marks('Bo Jansen')).toEqual(['Online', 'Busy'])
    expect(within(canvas.getByText('Bo Jansen').closest('li')!).getByText('Having lunch')).toBeVisible()
    expect(marks('Sanne de Vries (you)')).toEqual(['Away'])
    expect(marks('Jan Smit')).toEqual([])
  },
}

/** Without the app's presence or statuses, the members show their names alone, as before. */
export const MembersWithoutPresence: StoryObj = {
  tags: ['play'],
  render: () => (
    <WithSession session={sessionWith({ members: async () => members })}>
      <MembersPage current={sanneAsAdmin} />
    </WithSession>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Jan Smit')
    expect(canvas.queryAllByRole('img')).toEqual([])
  },
}

type InviteArgs = { inviteMany: Organizations['inviteMany'] }

const pendingTo = (email: string, appRoles: string[]) => ({ id: `i-${email}`, email, role: 'member' as const, appRoles, status: 'pending', expiresAt: '2026-10-17T09:00:00.000Z' })

/**
 * Inviting several people at once as a manager's grant allows: Accountant, which she does not hold herself. Without
 * mail each link shows; a refused address stays in the box with why.
 */
export const InviteWithGrantedRole: StoryObj<InviteArgs> = {
  tags: ['play'],
  args: {
    inviteMany: fn(async (_organizationId: string, input: { emails: string[]; appRoles?: string[] }) => ({
      invited: input.emails.filter((email) => email !== 'sanne@acme.example').map((email) => ({ invitation: pendingTo(email, input.appRoles ?? []), link: `https://erp.example.com/-/invitation?token=${email}.signature` })),
      failed: [{ email: 'sanne@acme.example', code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', message: 'User is already a member of this organization' }],
    })),
  },
  render: (args) => (
    <WithSession session={sessionWith({ invitations: async () => [], inviteMany: args.inviteMany })}>
      <InvitationsPage current={{ ...sanneAsAdmin, appRoles: ['manager'] }} />
    </WithSession>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByLabelText('Email addresses'), 'jan@ledger.example, sanne@acme.example{enter}kim@ledger.example')
    expect(canvas.getByRole('checkbox', { name: 'Sales' })).toHaveClass('opacity-60')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Accountant' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Invite 3' }))
    expect(args.inviteMany).toHaveBeenCalledWith('org-acme', { emails: ['jan@ledger.example', 'sanne@acme.example', 'kim@ledger.example'], role: 'member', appRoles: ['accountant'] })
    await canvas.findByText('https://erp.example.com/-/invitation?token=jan@ledger.example.signature')
    expect(canvas.getByText('https://erp.example.com/-/invitation?token=kim@ledger.example.signature')).toBeVisible()
    expect(canvas.getByText(/already a member/)).toBeVisible()
    expect(canvas.getByLabelText('Email addresses')).toHaveValue('sanne@acme.example')
  },
}

/** The app names the app roles an invitation starts with: the form starts with them ticked, and goes back to them after a send. */
export const InviteWithStartingRoles: StoryObj<InviteArgs> = {
  tags: ['play'],
  args: { inviteMany: fn(async (_organizationId: string, input: { emails: string[] }) => ({ invited: input.emails.map((email) => ({ invitation: pendingTo(email, ['sales']) })), failed: [] })) },
  render: (args) => {
    const session = sessionWith({ invitations: async () => [], inviteMany: args.inviteMany })
    const withStartingRoles: AuthSession = { ...session, status: async () => ({ ...(await session.status()), organizations: { create: 'everyone', roles, invitationAppRoles: ['sales'] } }) }
    return (
      <WithSession session={withStartingRoles}>
        <InvitationsPage current={sanneAsAdmin} />
      </WithSession>
    )
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByRole('checkbox', { name: 'Sales' })).toHaveAttribute('aria-checked', 'true'))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Sales' }))
    await userEvent.type(canvas.getByLabelText('Email addresses'), 'jan@ledger.example')
    await userEvent.click(canvas.getByRole('button', { name: 'Invite' }))
    expect(args.inviteMany).toHaveBeenCalledWith('org-acme', { emails: ['jan@ledger.example'], role: 'member', appRoles: [] })
    await canvas.findByText(/jan@ledger.example/)
    expect(canvas.getByRole('checkbox', { name: 'Sales' })).toHaveAttribute('aria-checked', 'true')
  },
}

// The sidebar with the app's "Invite people" entry, as the app draws it, and the dialog it opens.
const SidebarWithInvite = ({ current }: { current: CurrentOrganization }) => {
  const invite = useSidebarInvite('', current)
  // Says when the app's settings have loaded, which the entry follows
  const loaded = Boolean(useAuth().organizations)
  return (
    <div className="flex h-screen">
      <Sidebar mode="text-small" activeItem="" groups={invite.groups} />
      {invite.dialog}
      {loaded && <p className="p-4">Settings loaded</p>}
    </div>
  )
}

/** A session of an app that turns on the sidebar's "Invite people". */
const withSidebarInvite = (organizations: Partial<Organizations>): AuthSession => {
  const session = sessionWith(organizations)
  return { ...session, status: async () => ({ ...(await session.status()), organizations: { create: 'everyone', roles, sidebarInvite: true } }) }
}

/**
 * "Invite people" in the sidebar for an admin: a link to the invitations page, for a new tab, which a plain click opens
 * as a dialog over the page instead; a member gets no entry.
 */
export const SidebarInvite: StoryObj<InviteArgs> = {
  tags: ['play'],
  args: { inviteMany: fn(async (_organizationId: string, input: { emails: string[] }) => ({ invited: input.emails.map((email) => ({ invitation: pendingTo(email, []) })), failed: [] })) },
  render: (args) => (
    <WithSession session={withSidebarInvite({ inviteMany: args.inviteMany })}>
      <SidebarWithInvite current={sanneAsAdmin} />
    </WithSession>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const entry = await canvas.findByRole('link', { name: 'Invite people' })
    expect(entry).toHaveAttribute('href', '/-/organization/invitations')
    await userEvent.click(entry)
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Invite people' }))
    await userEvent.type(dialog.getByLabelText('Email addresses'), 'jan@ledger.example kim@ledger.example')
    await userEvent.click(dialog.getByRole('button', { name: 'Invite 2' }))
    expect(args.inviteMany).toHaveBeenCalledWith('org-acme', { emails: ['jan@ledger.example', 'kim@ledger.example'], role: 'member', appRoles: [] })
    await userEvent.click(dialog.getByRole('button', { name: 'Close' }))
    expect(within(document.body).queryByRole('dialog')).toBeNull()
  },
}

/** A member of the organization, who cannot invite, gets no "Invite people". */
export const SidebarInviteForAMember: StoryObj = {
  tags: ['play'],
  render: () => (
    <WithSession session={withSidebarInvite({})}>
      <SidebarWithInvite current={{ ...sanneAsAdmin, role: 'member' }} />
    </WithSession>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Settings loaded')
    expect(canvas.queryByRole('link', { name: 'Invite people' })).toBeNull()
  },
}

type InvitationArgs = { signUpFromInvitation: Organizations['signUpFromInvitation'] }

/** The page an invitation link opens for an address without an account: making one joins the organization. */
export const InvitationForANewAccount: StoryObj<InvitationArgs> = {
  tags: ['play'],
  args: { signUpFromInvitation: fn(async () => undefined) },
  render: (args) => {
    const session = sessionWith({
      invitation: async () => ({ organization: { id: 'org-acme', name: 'Acme' }, inviter: { name: 'Bo Jansen' }, email: 'jan@ledger.example', role: 'member', appRoles: ['accountant'], expiresAt: '2026-10-17T09:00:00.000Z', hasAccount: false }),
      signUpFromInvitation: args.signUpFromInvitation,
    })
    // Signed out, as someone opening the link for the first time is.
    return (
      <WithSession session={{ ...session, session: async () => undefined }}>
        <div className="h-screen"><InvitationPage token="i1.signature" onDone={fn()} signIn={{ href: '/-/sign-in', onFollow: fn() }} /></div>
      </WithSession>
    )
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Join Acme' })).toBeVisible()
    expect(canvas.getByText('Bo Jansen invites you to Acme as member, with Accountant.')).toBeVisible()
    await userEvent.type(canvas.getByLabelText('Your name'), 'Jan Smit')
    await userEvent.type(canvas.getByLabelText('Password'), 'correct horse battery')
    await userEvent.click(canvas.getByRole('button', { name: 'Create account and join' }))
    expect(args.signUpFromInvitation).toHaveBeenCalledWith('i1.signature', { name: 'Jan Smit', password: 'correct horse battery' })
  },
}

const everyOrganization = Array.from({ length: 25 }, (_, index) => ({ id: `org-${index}`, name: index === 7 ? 'Globex' : `Customer ${String(index).padStart(2, '0')}`, slug: index === 7 ? 'globex' : `customer-${String(index).padStart(2, '0')}` }))

/** A page of the stub's organizations, as the server answers: filtered by text, 20 from the offset. */
const searchEvery = async (query: string, offset = 0) => {
  const matching = everyOrganization.filter((organization) => organization.name.toLowerCase().includes(query.toLowerCase()))
  return { organizations: matching.slice(offset, offset + 20), total: matching.length }
}

/** Someone with a global role sees every organization, a page at a time, and narrows them by text. */
export const AllOrganizations: StoryObj<{ search: Organizations['search'] }> = {
  tags: ['play'],
  args: { search: fn(searchEvery) },
  render: (args) => (
    <WithSession session={sessionWith({ search: args.search })}>
      <OrganizationsPage basePath="" state={{ organizations: [], current: { organization: null, globalRoles: ['support'] }, reload: fn(), fresh: true, failed: false }} />
    </WithSession>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('You are not a member of any organization yet.')).toBeVisible()
    expect(await canvas.findByText('Customer 00')).toBeVisible()
    expect(await canvas.findByText('20 of 25')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Show more' }))
    expect(await canvas.findByText('Customer 24')).toBeVisible()
    expect(canvas.getByText('25 of 25')).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Show more' })).toBeNull()
    await userEvent.type(canvas.getByRole('textbox', { name: 'Search organizations' }), 'glo')
    expect(await canvas.findByText('1 of 1')).toBeVisible()
    expect(canvas.getByText('Globex')).toBeVisible()
    expect(canvas.queryByText('Customer 00')).toBeNull()
  },
}

/** Someone invited to an organization sees the invitation, and accepts it there; accepting opens the app in it. */
export const InvitationsForYou: StoryObj<{ acceptMine: Organizations['acceptMine'] }> = {
  tags: ['play'],
  // Never settles, so the story stays on the page instead of opening the app.
  args: { acceptMine: fn(() => new Promise<void>(() => {})) },
  render: (args) => (
    <WithSession session={sessionWith({ myInvitations: async () => [{ id: 'i1', email: 'sanne@acme.example', role: 'member', appRoles: ['sales'], status: 'pending', expiresAt: '2026-10-17T09:00:00.000Z', organizationName: 'Acme' }], acceptMine: args.acceptMine })}>
      <OrganizationsPage basePath="" state={{ organizations: [], current: { organization: null, globalRoles: [] }, reload: fn(), fresh: true, failed: false }} />
    </WithSession>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Invitations for you')).toBeVisible()
    expect(canvas.getByText('Acme')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Join Acme' }))
    await waitFor(() => expect(args.acceptMine).toHaveBeenCalledWith('i1'))
  },
}

/** Someone without a global role sees only the organizations they belong to. */
export const NotAnAdmin: StoryObj = {
  tags: ['play'],
  render: () => (
    <WithSession session={sessionWith({})}>
      <OrganizationsPage basePath="" state={{ organizations: [acme], current: { organization: acme, role: 'member', appRoles: [], memberId: 'm-sanne', globalRoles: [] }, reload: fn(), fresh: true, failed: false }} />
    </WithSession>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Acme')).toBeVisible()
    expect(canvas.queryByText('All organizations')).toBeNull()
    expect(canvas.queryByRole('textbox', { name: 'Search organizations' })).toBeNull()
  },
}

/** The organizations in the profile menu: the current one marked, the others a click away. */
export const ProfileMenuSwitcher: StoryObj<{ onSwitch: (id: string) => void }> = {
  tags: ['play'],
  args: { onSwitch: fn() },
  render: (args) => (
    <div className="flex h-96 items-end p-4">
      <div className="w-60">
        <ProfileMenu
          user={{ name: 'Sanne de Vries', email: 'sanne@acme.example', initials: 'SV', hue: 200, role: 'Admin', roleTone: 'violet' }}
          compact={false}
          open
          organizations={{ current: { id: 'org-acme', name: 'Acme' }, others: [{ id: 'org-globex', name: 'Globex' }], onSwitch: args.onSwitch }}
        />
      </div>
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(within(canvas.getByRole('group', { name: 'Organizations' })).getByText('Acme')).toBeVisible()
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Globex' }))
    expect(args.onSwitch).toHaveBeenCalledWith('org-globex')
  },
}
