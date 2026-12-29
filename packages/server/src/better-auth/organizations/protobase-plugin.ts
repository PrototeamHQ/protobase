import type { BetterAuthPlugin } from 'better-auth'
import { invitationLinkHook } from '../invitations/invitation-link-hook'
import { invitationEndpoints } from './invitation-endpoints'
import { inviteManyEndpoint } from './invite-many-endpoint'
import { memberEndpoints, type EndLost } from './member-endpoints'
import type { ResolvedOrganizations } from './options'
import { peopleEndpoint } from './people-endpoint'

/**
 * Protobase's endpoints beside Better Auth's organization plugin: inviting several addresses at once, accepting
 * invitations signed in, app roles, handing ownership over, the people of the organization one works in for its
 * members, and finding organizations for people with a global role. Without a mailer, whoever invites gets the link
 * in the answer.
 */
export const protobaseOrganizationPlugin = ({ resolved, mail, endLost }: { resolved: ResolvedOrganizations; mail: boolean; endLost: EndLost }) =>
  ({
    id: 'protobase-organizations',
    endpoints: { ...invitationEndpoints({ resolved }), ...inviteManyEndpoint({ resolved, mail }), ...memberEndpoints({ resolved, endLost }), peopleEndpoint },
    hooks: { after: mail ? [] : [invitationLinkHook(['/organization/invite-member'], resolved.invitationUrl)] },
  }) satisfies BetterAuthPlugin
