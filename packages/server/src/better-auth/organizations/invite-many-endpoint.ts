import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api'
import * as z from 'zod'
import { invitationPage, withInvitationLink } from '../invitations/invitation-link-hook'
import type { ResolvedOrganizations } from './options'

/** The most addresses one call invites. */
export const inviteManyLimit = 100

type Endpoint = (input: Record<string, unknown>) => Promise<unknown>

/** An address the call could not invite, with Better Auth's reason, such as `USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION`. */
export type FailedInvitation = { email: string; code: string; message: string }

const body = z.object({
  organizationId: z.string().min(1).optional(),
  emails: z.array(z.string()).min(1).max(inviteManyLimit),
  role: z.union([z.string(), z.array(z.string())]),
  appRoles: z.array(z.string()).nullish(),
})

/** The addresses as the call gives them, trimmed and lower-cased, each once and in their order, without empty ones. */
export const distinctAddresses = (emails: readonly string[]) => [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))]

const failure = (email: string, error: APIError): FailedInvitation => {
  const answer = error.body as { code?: string; message?: string } | undefined
  return { email, code: answer?.code ?? String(error.status), message: answer?.message ?? error.message }
}

/**
 * `POST /organization/invite-members` with `{ organizationId?, emails, role, appRoles? }`: invites each address, at most
 * `inviteManyLimit`, as Better Auth's `invite-member` does one, with the same organization role and app roles (or
 * `invitationAppRoles` without them). Answers `{ invited, failed }`: each invitation made, with its `link` without a
 * mailer, and each address refused, with why, such as an invalid address or one that is a member already. An address
 * refused leaves the others invited.
 */
export const inviteManyEndpoint = ({ resolved, mail }: { resolved: ResolvedOrganizations; mail: boolean }) => ({
  inviteMembers: createAuthEndpoint('/organization/invite-members', { method: 'POST', use: [sessionMiddleware], body }, async (ctx) => {
    const plugin = ctx.context.getPlugin('organization') as { endpoints: { createInvitation: Endpoint } } | null
    if (!plugin) throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Organizations are off' })
    const { emails, appRoles, ...common } = ctx.body
    const page = invitationPage(resolved.invitationUrl, ctx.context.baseURL)
    const invited: unknown[] = []
    const failed: FailedInvitation[] = []
    // One at a time, as Better Auth's own endpoint, so each runs its checks, hooks and mail.
    for (const email of distinctAddresses(emails)) {
      const sent = await inviteOne(plugin.endpoints.createInvitation, { ...ctx, body: { ...common, email, ...(appRoles && { appRoles }) } })
      if (sent instanceof APIError) failed.push(failure(email, sent))
      else invited.push(mail ? sent : await withInvitationLink(sent, ctx.context.secret, page))
    }
    return ctx.json({ invited, failed })
  }),
})

// Called as Better Auth's own plugins call another endpoint: with this request's context, answering its body. A
// refusal comes back as the error, for the address's line of the answer.
const inviteOne = async (createInvitation: Endpoint, input: Record<string, unknown>) => {
  try {
    const { response } = (await createInvitation({ ...input, asResponse: false, returnHeaders: true })) as { response: unknown }
    return response
  } catch (error) {
    if (error instanceof APIError) return error
    throw error
  }
}
