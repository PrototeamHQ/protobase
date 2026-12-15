import { describe, expect, it, vi } from 'vitest'
import { setMemberRoles } from '../src/better-auth/organizations/host'
import { organizationsApp } from './support/organizations-app'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

const { serve } = organizationsApp()

// Organizations as the shared app has them, with the app roles an invitation gives when its call names none.
const withInvitationAppRoles = (invitationAppRoles: string[]) => ({
  organizations: { default: { id: 'default', name: 'Default', slug: 'default' }, generateId: () => '3', create: 'everyone' as const, invitationAppRoles },
})

type Invited = { email: string; appRoles: string[]; link?: string }

describe('inviting several addresses at once', () => {
  it('invites each address with the same roles, gives each its link without a mailer, and says which it refused', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const answer = await app.request('/api/auth/organization/invite-members', {
      cookie: bo,
      body: { emails: ['jan@ledger.example', 'Kim@Example.com', 'not-an-address', 'sanne@example.com', 'jan@ledger.example'], role: 'member', appRoles: ['accountant'] },
    })
    expect(answer.status).toBe(200)
    const { invited, failed } = (await answer.json()) as { invited: Invited[]; failed: unknown[] }
    expect(invited.map(({ email, appRoles }) => ({ email, appRoles }))).toEqual([
      { email: 'jan@ledger.example', appRoles: ['accountant'] },
      { email: 'kim@example.com', appRoles: ['accountant'] },
    ])
    expect(invited.map(({ link }) => link)).toEqual([expect.stringMatching(/^http:\/\/localhost:5173\/-\/invitation\?token=/), expect.stringMatching(/^http:\/\/localhost:5173\/-\/invitation\?token=/)])
    expect(failed).toEqual([
      { email: 'not-an-address', code: 'INVALID_EMAIL', message: expect.any(String) },
      { email: 'sanne@example.com', code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', message: expect.any(String) },
    ])
    const pending = (await (await app.request('/api/auth/organization/list-invitations', { cookie: bo })).json()) as { email: string; status: string }[]
    expect(pending.filter((invitation) => invitation.status === 'pending').map((invitation) => invitation.email).sort()).toEqual(['jan@ledger.example', 'kim@example.com'])
  })

  it('emails each address with a mailer, and leaves the links out of the answer', async () => {
    const sent: { to: string }[] = []
    const app = await serve({ mailer: { send: async (message) => { sent.push(message); return {} } } }, { people: true })
    const answer = await app.request('/api/auth/organization/invite-members', { cookie: await app.signIn('bo@example.com'), body: { emails: ['jan@ledger.example', 'kim@example.com'], role: 'member', appRoles: [] } })
    const { invited } = (await answer.json()) as { invited: Invited[] }
    expect(invited.map((invitation) => invitation.link)).toEqual([undefined, undefined])
    await expect.poll(() => sent.map((message) => message.to).sort(), { timeout: 10_000 }).toEqual(['jan@ledger.example', 'kim@example.com'])
  })
})

describe('the app roles an invitation starts with', () => {
  it('gives invitationAppRoles to an invitation whose call names no app roles, and keeps the ones a call names', async () => {
    const app = await serve(withInvitationAppRoles(['sales']), { people: true })
    const bo = await app.signIn('bo@example.com')
    const one = (await (await app.request('/api/auth/organization/invite-member', { cookie: bo, body: { email: 'jan@ledger.example', role: 'member' } })).json()) as Invited
    expect(one.appRoles).toEqual(['sales'])
    const many = (await (await app.request('/api/auth/organization/invite-members', { cookie: bo, body: { emails: ['kim@example.com'], role: 'member' } })).json()) as { invited: Invited[] }
    expect(many.invited.map((invitation) => invitation.appRoles)).toEqual([['sales']])
    const named = (await (await app.request('/api/auth/organization/invite-member', { cookie: bo, body: { email: 'lou@example.com', role: 'member', appRoles: [] } })).json()) as Invited
    expect(named.appRoles).toEqual([])
  })

  it('checks them against what the inviter may give', async () => {
    const app = await serve(withInvitationAppRoles(['accountant']), { people: true })
    await setMemberRoles(app.auth, { organization: 'acme', email: 'sanne@example.com', role: 'admin', appRoles: ['sales'] })
    const sanne = await app.signIn('sanne@example.com')
    expect(await (await app.request('/api/auth/organization/invite-member', { cookie: sanne, body: { email: 'kim@example.com', role: 'member' } })).json()).toMatchObject({ code: 'APP_ROLE_NOT_GRANTABLE' })
    const many = (await (await app.request('/api/auth/organization/invite-members', { cookie: sanne, body: { emails: ['kim@example.com'], role: 'member' } })).json()) as { failed: unknown[] }
    expect(many.failed).toEqual([{ email: 'kim@example.com', code: 'APP_ROLE_NOT_GRANTABLE', message: expect.any(String) }])
  })
})
