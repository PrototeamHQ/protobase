import { useQuery } from '@tanstack/react-query'
import { useCallback, useContext, useMemo } from 'react'
import { keys } from '../data/query-keys'
import { AuthError, type GrantSummary, type CurrentOrganization, type OrganizationMember, type OrganizationRole, type PersonStatus } from '@protobase/client'
import { AccountSection, SectionError } from '../account/account-section'
import { PageHeader } from '../app-shell'
import { authMessage } from '../auth/auth-messages'
import { useAuth } from '../auth/auth-provider'
import { PersonRow } from '../people/person-row'
import { presenceOf, useShownPeople, type Presence, type PresenceByUser } from '../presence/presence'
import { StatusMark } from '../status/status-mark'
import { useStatuses } from '../status/use-statuses'
import { Button } from '../primitives/button'
import { Spinner } from '../primitives/spinner'
import { useClient } from '../data/api-provider'
import { MetaContext } from '../data/meta-context'
import { MemberGrants } from './grants/grant-editor'
import { grantTree, type Branch } from './grants/tree'
import { grantsKey } from './grants/use-branch'
import { AppRolesPicker } from './app-roles-picker'
import { assignableOrganizationRoles, grantableRoles, organizationRoleLabel } from './organization-paths'
import { useAction } from './use-action'
import { text } from './messages'
import { useOrganizationText } from './organization-word'

const MemberRow = ({ member, current, status, presence, onChanged, summary, branches }: { summary?: GrantSummary; branches: Branch[]; member: OrganizationMember; current: CurrentOrganization; status?: PersonStatus | undefined; presence?: Presence | undefined; onChanged: () => void }) => {
  const { session, organizations } = useAuth()
  const t = useOrganizationText()
  const organizationId = current.organization!.id
  const { busy, error, run } = useAction()
  const roles = organizations?.roles ?? []
  const self = member.id === current.memberId
  const organizationRoles = assignableOrganizationRoles(current)
  // Only an owner changes an owner, as the server checks too.
  const roleLocked = member.role === 'owner' && current.role !== 'owner'
  const membershipRoles = roles.filter((role) => role.membership)
  return (
    <PersonRow
      name={member.name}
      email={member.email}
      self={self}
      error={error}
      {...((status || presence) && { status: <StatusMark status={status} presence={presence} /> })}
      actions={
        <>
          <select
            aria-label={t('roleOf', { name: member.name })}
            value={member.role}
            disabled={busy || roleLocked}
            onChange={(event) => void run(async () => { await session.organizations.setRole(organizationId, member.id, event.target.value as OrganizationRole); onChanged() })}
            className="h-7 rounded-md border border-border-strong bg-background px-2 text-body"
          >
            {(roleLocked ? [member.role] : organizationRoles).map((role) => <option key={role} value={role}>{organizationRoleLabel(role)}</option>)}
          </select>
          {!self && (
            <Button size="sm" variant="danger" loading={busy} disabled={roleLocked} onClick={() => void run(async () => { await session.organizations.removeMember(organizationId, member.id); onChanged() })}>
              {text('remove')}
            </Button>
          )}
        </>
      }
    >
      <AppRolesPicker roles={membershipRoles} selected={member.appRoles} grantable={grantableRoles(roles, current)} disabled={busy} onChange={(selected) => void run(async () => { await session.organizations.setAppRoles(member.id, selected); onChanged() })} />
      {summary && <MemberGrants editor={{ organization: organizationId, memberId: member.id, name: member.name }} branches={branches} summary={summary} />}
    </PersonRow>
  )
}

/**
 * The members of the organization one works in, for its owners and admins: organization roles, which decide who
 * manages it, and app roles, which decide what each sees and does; only roles the person may give can change. In an
 * app with status, `statuses` puts each member's beside their name (see `useStatuses`), and `presence`, the app's, puts
 * whether they are online or away before it (see `usePresence`).
 */
export const MembersPage = ({ current, statuses, presence }: { current?: CurrentOrganization; statuses?: readonly PersonStatus[] | undefined; presence?: PresenceByUser | undefined }) => {
  const { session, organizations } = useAuth()
  const t = useOrganizationText()
  const organizationId = current?.organization?.id
  // A query, so the start cache keeps the members and the page's first frame lists them
  const query = useQuery({ queryKey: keys.organizationMembers(organizationId ?? ''), queryFn: () => session.organizations.members(organizationId!), enabled: Boolean(organizationId), retry: false })
  const client = useClient()
  const meta = useContext(MetaContext)
  const enabled = Boolean(organizationId && organizations?.recordGrants)
  const summaries = useQuery({
    queryKey: [...grantsKey(organizationId ?? ''), 'summary'],
    enabled,
    meta: { startCache: false },
    gcTime: 0,
    queryFn: () => client.recordGrants.summary(),
    retry: false,
  })
  const branches = useMemo(() => grantTree(summaries.data?.resources ?? [], meta), [summaries.data, meta])
  const counts = new Map(summaries.data?.members.map((summary) => [summary.memberId, summary]))
  const members = query.data
  const ids = members?.map((member) => member.userId) ?? []
  useShownPeople(ids)
  const readStatuses = useStatuses(statuses ? [] : ids).data
  const byUser = new Map((statuses ?? readStatuses ?? []).map((status) => [status.userId, status]))
  const error = query.error ? (query.error instanceof AuthError ? authMessage(query.error) : text('couldNotReadMembers')) : undefined
  const { refetch } = query
  const refresh = summaries.refetch
  const load = useCallback(() => {
    void refetch()
    if (enabled) void refresh()
  }, [refetch, refresh, enabled])
  if (!current?.organization) return null
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 md:px-6">
      <PageHeader title={text('members')} subtitle={text('whoWorks', { organization: current.organization.name })} />
      <AccountSection title={text('members')} description={enabled ? text('grantDescription') : t('membersDescription')}>
        <SectionError message={error ?? (summaries.isError ? text('grantsFailed') : undefined)} />
        {members ? (
          <ul className="divide-y rounded-md border">
            {members.map((member) => <MemberRow key={`${member.id}/${member.role}/${member.appRoles.join()}`} member={member} current={current} branches={branches} summary={enabled && !summaries.isError ? counts.get(member.id) : undefined} status={byUser.get(member.userId)} presence={presenceOf(presence, member.userId)} onChanged={load} />)}
          </ul>
        ) : (
          !error && <div className="flex items-center gap-2 text-muted-foreground"><Spinner /> {text('loading')}</div>
        )}
      </AccountSection>
    </div>
  )
}
