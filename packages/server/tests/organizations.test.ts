import { decodeJwt } from 'jose'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { everyOrganization } from '@protobase/query'
import { authSchemaMigration } from '../src/better-auth/auth-schema'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth, type CreateAuthOptions } from '../src/better-auth/create-auth'
import { addAppRoleToOwners, addMember, createOrganization, isMemberByEmail, listOrganizations, removeMember, setMemberRoles } from '../src/better-auth/organizations/host'
import { issueToken } from '../src/better-auth/tokens'
import { createUser, listUsers } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import type { AuditEvent } from '../src/types'
import { allResources, createFixtureDb } from '../../../test-support/server'
import { openSnapshotDb, settled, type SnapshotDb } from '../../../test-support/sql-snapshot'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

const origin = 'http://localhost:5173'
const secret = 'test-secret-test-secret-test-secret-1234'
const password = 'correct horse battery'

// The fixture's tenant columns are integers holding 1 and 2, so the organizations get those ids.
const roles: CreateAuthOptions['roles'] = {
  support: 'Support',
  manager: { label: 'Manager', grants: ['accountant'] },
  sales: 'Sales',
  accountant: 'Accountant',
}

let fixture: Awaited<ReturnType<typeof createFixtureDb>>
let migrated: SnapshotDb
let peopled: SnapshotDb

// Made, then given the time to check its schema in the background, so its queries come before the test's.
const authOn = async (store: SnapshotDb, ids: string[], options: Partial<CreateAuthOptions> = {}) => {
  const auth = createAuth({
    database: { dialect: store.dialect, type: 'postgres' },
    baseURL: origin,
    secret,
    mailer: false,
    signInPerMinute: 100,
    roles,
    organizations: { default: { id: 'default', name: 'Default', slug: 'default' }, generateId: () => ids.shift()!, create: 'everyone' },
    ...options,
  })
  // The check starts once its context is made, which a busy machine can take longer for than settled() waits.
  await auth.$context
  await settled()
  return auth
}

// The migrated auth store, and a copy of it with the people below, made once: hashing their passwords and making their
// organizations is most of what these tests would repeat.
beforeAll(async () => {
  fixture = await createFixtureDb()
  migrated = await openSnapshotDb('auth')
  peopled = await migrated.clone()
  await people(await authOn(peopled, ['1', '2']))
})
afterAll(async () => { await fixture.db.destroy() })

let client = 0

/** An app with organizations on a copy of the migrated auth store, with the people below in it when `people` says so. */
const serve = async (options: Partial<CreateAuthOptions> = {}, { people = false } = {}) => {
  const store = await (people ? peopled : migrated).clone()
  const auth = await authOn(store, people ? ['3'] : ['1', '2', '3'], options)
  const audited: AuditEvent[] = []
  const audit = { publish: async (event: AuditEvent) => void audited.push(event) }
  const app = createAdmin({ resources: allResources, db: fixture.db, authenticate: betterAuthAuthenticator({ auth }), auth, options: { audit } })
  const address = `198.51.100.${++client}`
  const request = (path: string, init: { body?: unknown; cookie?: string; token?: string; headers?: Record<string, string> } = {}) =>
    app.request(`${origin}${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        'x-forwarded-for': address,
        ...(init.cookie && { cookie: init.cookie }),
        ...(init.token && { authorization: `Bearer ${init.token}` }),
        ...init.headers,
      },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const signIn = async (email: string) => {
    const response = await request('/api/auth/sign-in/email', { body: { email, password } })
    expect(response.status).toBe(200)
    return response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  }
  const tokenOf = async (cookie: string) => ((await (await request('/api/auth/token', { cookie })).json()) as { token: string }).token
  return { auth, store, audited, request, signIn, tokenOf }
}

/** Root (superuser), Bo (owns Acme), Sanne (sales in Acme), Ana (global support, in no organization). */
const people = async (auth: ReturnType<typeof createAuth>) => {
  await createUser(auth, { email: 'root@example.com', password })
  await createUser(auth, { email: 'bo@example.com', password })
  await createUser(auth, { email: 'sanne@example.com', password })
  await createUser(auth, { email: 'ana@example.com', password, role: 'support' })
  const acme = await createOrganization(auth, { name: 'Acme', slug: 'acme', owner: 'bo@example.com' })
  const globex = await createOrganization(auth, { name: 'Globex', slug: 'globex', owner: 'root@example.com' })
  await addMember(auth, { organization: 'acme', email: 'sanne@example.com', appRoles: ['sales'] })
  return { acme: acme.organization, globex: globex.organization }
}

describe('the auth schema with organizations', () => {
  it('has the organization tables and columns in snake_case in every store, and the server starts', async () => {
    const { auth, store } = await serve()
    const { rows } = await store.query<{ name: string }>(
      "select table_name || '.' || column_name as name from information_schema.columns where (table_name, column_name) in (('organization', 'slug'), ('member', 'app_roles'), ('session', 'active_organization_id'), ('user', 'last_organization_id')) order by 1",
    )
    expect(rows.map((row) => row.name)).toEqual(['member.app_roles', 'organization.slug', 'session.active_organization_id', 'user.last_organization_id'])
    expect(await authSchemaMigration(auth)).toBeUndefined()
  })

  it('writes no step once organizations are off, the store keeping their tables', async () => {
    const auth = createAuth({ database: { dialect: (await migrated.clone()).dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false })
    expect(await authSchemaMigration(auth)).toBeUndefined()
    expect(auth.organizations).toBeUndefined()
  })
})

describe('organizations on the host', () => {
  it('make the creator owner with every app role a member can hold, and keep members with the roles given', async () => {
    const { auth } = await serve({}, { people: true })
    expect((await listOrganizations(auth, everyOrganization('the test reads every organization'))).organizations).toEqual([
      { id: '1', name: 'Acme', slug: 'acme', members: expect.arrayContaining([
        { email: 'bo@example.com', role: 'owner', appRoles: ['support', 'manager', 'sales', 'accountant'] },
        { email: 'sanne@example.com', role: 'member', appRoles: ['sales'] },
      ]) },
      { id: '2', name: 'Globex', slug: 'globex', members: [{ email: 'root@example.com', role: 'owner', appRoles: ['support', 'manager', 'sales', 'accountant'] }] },
      // The default organization, which turning organizations on made, only stands in while they are off: nobody owns it.
      { id: 'default', name: 'Default', slug: 'default', members: [] },
    ])
    await expect(addMember(auth, { organization: 'acme', email: 'ana@example.com', appRoles: ['admin'] })).rejects.toThrow('A member cannot hold "admin"')
    await expect(createOrganization(auth, { name: 'Acme again', slug: 'acme', owner: 'bo@example.com' })).rejects.toThrow('exists already')
  })

  it("read and change one organization's people only, when kept to it", async () => {
    const { auth } = await serve({}, { people: true })
    expect((await listOrganizations(auth, '2')).organizations).toEqual([
      { id: '2', name: 'Globex', slug: 'globex', members: [{ email: 'root@example.com', role: 'owner', appRoles: ['support', 'manager', 'sales', 'accountant'] }] },
    ])
    expect((await listUsers(auth, { scope: '1' })).users.map(({ email }) => email)).toEqual(['bo@example.com', 'sanne@example.com'])
    expect((await listUsers(auth, { scope: everyOrganization('the test reads every organization') })).users).toHaveLength(4)
    expect([await isMemberByEmail(auth, '1', 'sanne@example.com'), await isMemberByEmail(auth, '2', 'sanne@example.com'), await isMemberByEmail(auth, '1', 'nobody@example.com')]).toEqual([true, false, false])
    await addMember(auth, { organization: 'globex', email: 'sanne@example.com', role: 'owner' })
    await setMemberRoles(auth, { organization: 'globex', email: 'sanne@example.com', appRoles: ['sales'] })
    // Only Globex's owners get the role: root, and Sanne, who lacked it.
    expect(await addAppRoleToOwners(auth, '2', 'manager')).toBe(1)
    await removeMember(auth, { organization: 'globex', email: 'sanne@example.com' })
    await expect(setMemberRoles(auth, { organization: 'globex', email: 'root@example.com', role: 'member' })).rejects.toThrow('Cannot demote the last owner')
    expect((await listOrganizations(auth, everyOrganization('the test reads every organization'))).organizations.map(({ slug, members }) => [slug, members.map(({ email, appRoles }) => `${email}:${appRoles.length}`)])).toEqual([
      ['acme', ['bo@example.com:4', 'sanne@example.com:1']],
      ['globex', ['root@example.com:4']],
      ['default', []],
    ])
  })
})

const claimsOf = async (app: Awaited<ReturnType<typeof serve>>, cookie: string) => decodeJwt(await app.tokenOf(cookie))

describe('the first user', () => {
  it('owns, with every app role, the organizations made before anyone, such as by a seed, but not the default one', async () => {
    const { auth, store } = await serve()
    await store.exec(`insert into organization (id, name, slug, created_at) values ('1', 'Seeded', 'seeded', now())`)
    await createUser(auth, { email: 'root@example.com', password })
    await createUser(auth, { email: 'bo@example.com', password })
    expect((await listOrganizations(auth, everyOrganization('the test reads every organization'))).organizations).toEqual([
      { id: 'default', name: 'Default', slug: 'default', members: [] },
      { id: '1', name: 'Seeded', slug: 'seeded', members: [{ email: 'root@example.com', role: 'owner', appRoles: ['support', 'manager', 'sales', 'accountant'] }] },
    ])
  })

  it('starts in no organization on a fresh store, so they name their first one', async () => {
    const app = await serve()
    await createUser(app.auth, { email: 'root@example.com', password })
    expect((await listOrganizations(app.auth, everyOrganization('the test reads every organization'))).organizations).toEqual([{ id: 'default', name: 'Default', slug: 'default', members: [] }])
    expect(await claimsOf(app, await app.signIn('root@example.com'))).not.toHaveProperty('org')
  })
})

describe('the organization a new session starts in', () => {
  it('is the default organization for a member whose only membership is there, as after turning organizations on', async () => {
    const app = await serve({}, { people: true })
    await addMember(app.auth, { organization: 'default', email: 'ana@example.com' })
    expect(await claimsOf(app, await app.signIn('ana@example.com'))).toMatchObject({ org: 'default' })
  })
})

describe('the token of a signed-in person', () => {
  it('carries the organization they start in, their organization role and app roles; the API sees only its rows', async () => {
    const { auth, request, signIn, tokenOf } = await serve({}, { people: true })
    const token = await tokenOf(await signIn('sanne@example.com'))
    expect(decodeJwt(token)).toMatchObject({ role: 'user', org: '1', org_role: 'member', app_roles: ['sales'] })
    const companies = await (await request('/api/v1/companies?page_size=500&fields=id,organizationId', { token })).json()
    expect(companies.items.length).toBeGreaterThan(0)
    expect(new Set(companies.items.map((company: { organizationId: number }) => company.organizationId))).toEqual(new Set([1]))
  })

  it('carries one role, the first of the global roles and then the membership roles, never the placeholder user', async () => {
    const { auth, signIn, tokenOf } = await serve({}, { people: true })
    const authenticate = betterAuthAuthenticator({ auth })
    const session = await authenticate(new Request(origin, { headers: { authorization: `Bearer ${await tokenOf(await signIn('root@example.com'))}` } }))
    // Root starts in Globex, the first they own.
    expect(session).toEqual({ user: { id: expect.any(String), roles: ['admin'] }, tenant: '2', organization: { id: '2', role: 'owner' }, signIn: { session: expect.any(String), staff: false, strongAt: expect.any(Function) }, memberships: expect.any(Function) })
    const sanne = await authenticate(new Request(origin, { headers: { authorization: `Bearer ${await tokenOf(await signIn('sanne@example.com'))}` } }))
    expect(sanne.user.roles).toEqual(['sales'])
    expect(sanne.organization).toEqual({ id: '1', role: 'member' })
  })

  it('has no organization for someone in none, and the tenant resources refuse them', async () => {
    const { auth, request, signIn, tokenOf } = await serve({}, { people: true })
    const token = await tokenOf(await signIn('ana@example.com'))
    expect(decodeJwt(token)).not.toHaveProperty('org')
    expect((await request('/api/v1/companies', { token })).status).toBe(403)
  })
})

// A token's claims apart from those of the moment it was made and the session it came from.
const lastingClaims = (token: string) => {
  const { iat, exp, sid, jti, ...claims } = decodeJwt(token)
  return claims
}

describe('a token from issueToken', () => {
  it('has the claims of a new session\'s token, and reads the tenant rows its app role may read', async () => {
    const { auth, request, signIn, tokenOf } = await serve({}, { people: true })
    const { token } = await issueToken(auth, { email: 'sanne@example.com' })
    expect(lastingClaims(token)).toEqual(lastingClaims(await tokenOf(await signIn('sanne@example.com'))))
    expect(decodeJwt(token)).toMatchObject({ org: '1', org_role: 'member', app_roles: ['sales'] })
    const companies = await (await request('/api/v1/companies?page_size=500&fields=id,organizationId', { token })).json()
    expect(companies.items.length).toBeGreaterThan(0)
    expect(new Set(companies.items.map((company: { organizationId: number }) => company.organizationId))).toEqual(new Set([1]))
  })

  it('has no organization for someone in none', async () => {
    const { auth } = await serve({}, { people: true })
    expect(decodeJwt((await issueToken(auth, { email: 'ana@example.com' })).token)).not.toHaveProperty('org')
  })

  it('works in the organization named, by slug or id, and is refused one the person may not work in', async () => {
    const { auth, request } = await serve({}, { people: true })
    await addMember(auth, { organization: 'globex', email: 'sanne@example.com', appRoles: ['accountant'] })
    const { token } = await issueToken(auth, { email: 'sanne@example.com', organization: 'globex' })
    expect(decodeJwt(token)).toMatchObject({ role: 'user', org: '2', org_role: 'member', app_roles: ['accountant'] })
    const companies = await (await request('/api/v1/companies?page_size=500&fields=id,organizationId', { token })).json()
    expect(new Set(companies.items.map((company: { organizationId: number }) => company.organizationId))).toEqual(new Set([2]))
    expect(decodeJwt((await issueToken(auth, { email: 'sanne@example.com', organization: '1' })).token)).toMatchObject({ org: '1', app_roles: ['sales'] })
    await expect(issueToken(auth, { email: 'bo@example.com', organization: 'globex' })).rejects.toThrow('may not work in organization "globex"')
    await expect(issueToken(auth, { email: 'bo@example.com', organization: 'nowhere' })).rejects.toThrow('No organization "nowhere"')
  })
})

describe('inviting people', () => {
  it('gives the inviter the link without a mailer, and makes an account for a new address from it', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const invited = await app.request('/api/auth/organization/invite-member', { cookie: bo, body: { email: 'jan@ledger.example', role: 'member', appRoles: ['accountant'] } })
    expect(invited.status).toBe(200)
    const { link } = (await invited.json()) as { link: string }
    expect(link).toMatch(/^http:\/\/localhost:5173\/-\/invitation\?token=/)
    const token = decodeURIComponent(new URL(link).searchParams.get('token')!)

    const preview = await (await app.request(`/api/auth/invitation?token=${encodeURIComponent(token)}`)).json()
    expect(preview).toMatchObject({ organization: { id: '1', name: 'Acme' }, inviter: { name: 'bo' }, email: 'jan@ledger.example', role: 'member', appRoles: ['accountant'], hasAccount: false })
    expect((await app.request(`/api/auth/invitation?token=${encodeURIComponent(token.slice(0, -2))}`)).status).toBe(400)

    const signedUp = await app.request('/api/auth/invitation/sign-up', { body: { token, name: 'Jan', password } })
    expect(signedUp.status).toBe(200)
    const jan = signedUp.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    expect(await claimsOf(app, jan)).toMatchObject({ role: 'user', org: '1', org_role: 'member', app_roles: ['accountant'] })
    // The link works once
    expect((await app.request('/api/auth/invitation/sign-up', { body: { token, name: 'Jan', password } })).status).toBe(400)
    expect(await app.signIn('jan@ledger.example')).toContain('session_token')
  })

  it('emails the link with a mailer, and leaves it out of the answer', async () => {
    const sent: { to: string; subject: string; text: string }[] = []
    const app = await serve({ mailer: { send: async (message) => { sent.push(message); return {} } } }, { people: true })
    const answer = await (await app.request('/api/auth/organization/invite-member', { cookie: await app.signIn('bo@example.com'), body: { email: 'jan@ledger.example', role: 'member', appRoles: ['accountant'] } })).json()
    expect(answer).not.toHaveProperty('link')
    // Mail goes out after the answer
    await expect.poll(() => sent.length, { timeout: 10_000 }).toBe(1)
    expect(sent[0]).toMatchObject({ to: 'jan@ledger.example', subject: 'Join Acme on Protobase', text: expect.stringContaining('http://localhost:5173/-/invitation?token=') })
    const token = decodeURIComponent(/token=(\S+)/.exec(sent[0]!.text)![1]!)
    expect((await app.request(`/api/auth/invitation?token=${encodeURIComponent(token)}`)).status).toBe(200)
  })

  it('lets someone with an account accept signed in as the invited address only', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const { link } = (await (await app.request('/api/auth/organization/invite-member', { cookie: bo, body: { email: 'ana@example.com', role: 'member', appRoles: ['sales'] } })).json()) as { link: string }
    const token = new URL(link).searchParams.get('token')!
    expect((await app.request('/api/auth/invitation/sign-up', { body: { token, name: 'Ana', password } })).status).toBe(400)
    expect(await (await app.request('/api/auth/invitation/accept', { cookie: await app.signIn('sanne@example.com'), body: { token } })).json()).toMatchObject({ code: 'NOT_THE_INVITED_ADDRESS' })
    const ana = await app.signIn('ana@example.com')
    expect((await app.request('/api/auth/invitation/accept', { cookie: ana, body: { token } })).status).toBe(200)
    // Her first role is the global support; the membership's sales is one to switch to.
    expect(await claimsOf(app, ana)).toMatchObject({ role: 'support', org: '1', org_role: 'member', app_roles: [] })
    expect((await app.request('/api/auth/organization/accept-invitation', { cookie: ana, body: { invitationId: invitationIdFrom(token) } })).status).toBe(404)
  })

  it('refuses app roles the inviter neither holds nor is granted by a role they hold', async () => {
    const app = await serve({}, { people: true })
    await setMemberRoles(app.auth, { organization: 'acme', email: 'sanne@example.com', role: 'admin', appRoles: ['sales'] })
    const sanne = await app.signIn('sanne@example.com')
    const invite = (appRoles: string[], email = 'kim@example.com') => app.request('/api/auth/organization/invite-member', { cookie: sanne, body: { email, role: 'member', appRoles } })
    expect(await (await invite(['accountant'])).json()).toMatchObject({ code: 'APP_ROLE_NOT_GRANTABLE' })
    expect((await invite(['sales'])).status).toBe(200)
    // manager grants accountant
    await setMemberRoles(app.auth, { organization: 'acme', email: 'sanne@example.com', appRoles: ['manager'] })
    expect((await invite(['accountant'], 'lou@example.com')).status).toBe(200)
  })
})

const invitationIdFrom = (token: string) => token.slice(0, token.lastIndexOf('.'))

describe('managing members', () => {
  it('changes app roles only within what the caller may give, and only for owners, admins and superusers', async () => {
    const app = await serve({}, { people: true })
    const members = await (await app.request('/api/auth/organization/list-members?organizationId=1', { cookie: await app.signIn('bo@example.com') })).json()
    const sanneId = members.members.find((member: { user: { email: string } }) => member.user.email === 'sanne@example.com').id
    const bo = await app.signIn('bo@example.com')
    expect(await (await app.request('/api/auth/organization/set-app-roles', { cookie: bo, body: { memberId: sanneId, appRoles: ['sales', 'accountant'] } })).json()).toMatchObject({ member: { appRoles: ['sales', 'accountant'] } })
    const sanne = await app.signIn('sanne@example.com')
    expect(await (await app.request('/api/auth/organization/set-app-roles', { cookie: sanne, body: { memberId: sanneId, appRoles: ['sales'] } })).json()).toMatchObject({ code: 'NOT_AN_ORGANIZATION_ADMIN' })
    await setMemberRoles(app.auth, { organization: 'acme', email: 'sanne@example.com', role: 'admin', appRoles: ['sales', 'accountant'] })
    const boId = members.members.find((member: { user: { email: string } }) => member.user.email === 'bo@example.com').id
    // Sanne may not take manager away from Bo: she does not hold it, nor a role that grants it
    expect(await (await app.request('/api/auth/organization/set-app-roles', { cookie: sanne, body: { memberId: boId, appRoles: ['support', 'sales', 'accountant'] } })).json()).toMatchObject({ code: 'APP_ROLE_NOT_GRANTABLE' })
    const root = await app.signIn('root@example.com')
    expect((await app.request('/api/auth/organization/set-app-roles', { cookie: root, body: { memberId: sanneId, appRoles: ['manager'] } })).status).toBe(200)
  })

  it('lists members with their app roles, and answers the organization a session works in', async () => {
    const app = await serve({}, { people: true })
    const sanne = await app.signIn('sanne@example.com')
    const { members } = await (await app.request('/api/auth/organization/list-members?organizationId=1', { cookie: sanne })).json()
    expect(members).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'member', appRoles: ['sales'], user: expect.objectContaining({ email: 'sanne@example.com' }) })]))
    expect(await (await app.request('/api/auth/organization/current', { cookie: sanne })).json()).toEqual({
      organization: { id: '1', name: 'Acme', slug: 'acme', logo: null },
      role: 'member',
      appRoles: ['sales'],
      memberId: expect.any(String),
      globalRoles: [],
    })
    const ana = await app.signIn('ana@example.com')
    expect(await (await app.request('/api/auth/organization/current', { cookie: ana })).json()).toEqual({ organization: null, globalRoles: ['support'] })
    expect((await (await app.request('/api/auth/status')).json()).organizations).toEqual({
      create: 'everyone',
      roles: [
        { name: 'admin', label: 'Superuser', membership: false, grants: [] },
        { name: 'support', label: 'Support', membership: true, grants: [] },
        { name: 'manager', label: 'Manager', membership: true, grants: ['accountant'] },
        { name: 'sales', label: 'Sales', membership: true, grants: [] },
        { name: 'accountant', label: 'Accountant', membership: true, grants: [] },
        { name: 'user', label: 'No global role', membership: false, grants: [] },
      ],
    })
  })

  it("answers the people of the organization one works in to its members only, by user id and name, never an address", async () => {
    const app = await serve({}, { people: true })
    const sanne = await app.signIn('sanne@example.com')
    const { members } = await (await app.request('/api/auth/organization/list-members?organizationId=1', { cookie: sanne })).json()
    const userIdOf = (email: string) => members.find((member: { user: { email: string } }) => member.user.email === email).userId
    const acme = { people: [{ id: userIdOf('bo@example.com'), name: 'bo' }, { id: userIdOf('sanne@example.com'), name: 'sanne' }] }
    const answer = await app.request('/api/auth/organization/people', { cookie: sanne })
    const body = await answer.text()
    expect(JSON.parse(body)).toEqual(acme)
    expect(body).not.toContain('@example.com')
    // Another organization's id in the request changes nothing: the session's organization decides
    expect(await (await app.request('/api/auth/organization/people?organizationId=2', { cookie: sanne })).json()).toEqual(acme)
    expect(JSON.stringify(await (await app.request('/api/auth/organization/people', { cookie: await app.signIn('root@example.com') })).json())).not.toContain(userIdOf('sanne@example.com'))
    // A global role that enters an organization without being a member of it does not get them
    const ana = await app.signIn('ana@example.com')
    expect((await app.request('/api/auth/organization/people', { cookie: ana })).status).toBe(403)
    expect((await app.request('/api/auth/organization/switch', { cookie: ana, body: { organizationId: '1' } })).status).toBe(200)
    expect((await app.request('/api/auth/organization/people', { cookie: ana })).status).toBe(403)
    expect((await app.request('/api/auth/organization/people')).status).toBe(401)
    expect((await app.request('/api/auth/organization/remove-member', { cookie: await app.signIn('bo@example.com'), body: { memberIdOrEmail: 'sanne@example.com', organizationId: '1' } })).status).toBe(200)
    expect((await app.request('/api/auth/organization/people', { cookie: sanne })).status).toBe(403)
  })

  it('hands ownership over in one step', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const members = await (await app.request('/api/auth/organization/list-members?organizationId=1', { cookie: bo })).json()
    const sanneId = members.members.find((member: { user: { email: string } }) => member.user.email === 'sanne@example.com').id
    expect((await app.request('/api/auth/organization/transfer-ownership', { cookie: await app.signIn('sanne@example.com'), body: { memberId: sanneId } })).status).toBe(403)
    expect((await app.request('/api/auth/organization/transfer-ownership', { cookie: bo, body: { memberId: sanneId } })).status).toBe(200)
    const acme = (await listOrganizations(app.auth, everyOrganization('the test reads every organization'))).organizations[0]!
    expect(acme.members).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'sanne@example.com', role: 'owner' }), expect.objectContaining({ email: 'bo@example.com', role: 'admin' })]))
  })

  it('takes a removed member out of the organization on their other sessions, and ends the token they hold', async () => {
    // Checked in the store, which ends the token at once rather than at the next read of the revocations.
    const app = await serve({ tokens: { check: 'database' } }, { people: true })
    const sanne = await app.signIn('sanne@example.com')
    expect(await claimsOf(app, sanne)).toMatchObject({ org: '1' })
    const token = await app.tokenOf(sanne)
    expect((await app.request('/api/v1/companies?page_size=1', { token })).status).toBe(200)
    expect((await app.request('/api/auth/organization/remove-member', { cookie: await app.signIn('bo@example.com'), body: { memberIdOrEmail: 'sanne@example.com', organizationId: '1' } })).status).toBe(200)
    expect((await app.request('/api/v1/companies?page_size=1', { token })).status).toBe(401)
    expect(await claimsOf(app, sanne)).not.toHaveProperty('org')
  })

  it('takes a removed member out of the organization on every session, past the 100 rows a read returns untold', async () => {
    const app = await serve({}, { people: true })
    await app.store.query(`insert into session (id, user_id, token, expires_at, updated_at, active_organization_id)
      select 'many-' || i, u.id, 'many-token-' || i, timestamptz '2026-08-02 00:00:00+00', timestamptz '2026-08-01 00:00:00+00', '1'
      from "user" u, generate_series(1, 150) i where u.email = 'sanne@example.com'`)
    expect((await app.request('/api/auth/organization/remove-member', { cookie: await app.signIn('bo@example.com'), body: { memberIdOrEmail: 'sanne@example.com', organizationId: '1' } })).status).toBe(200)
    const { rows } = await app.store.query(`select count(*)::int as left_in from session s join "user" u on u.id = s.user_id where u.email = 'sanne@example.com' and s.active_organization_id is not null`)
    expect(rows).toEqual([{ left_in: 0 }])
  })
})

describe('working in another organization', () => {
  it('lets someone with a global role enter any organization, audited, with only their global roles there', async () => {
    const app = await serve({}, { people: true })
    const ana = await app.signIn('ana@example.com')
    const found = await (await app.request('/api/auth/organization/search?query=Glo', { cookie: ana })).json()
    expect(found).toEqual({ organizations: [{ id: '2', name: 'Globex', slug: 'globex' }], total: 1 })
    const every = await (await app.request('/api/auth/organization/search', { cookie: ana })).json()
    expect(every.total).toBe(every.organizations.length)
    expect(every.organizations).toContainEqual({ id: '2', name: 'Globex', slug: 'globex' })
    const second = await (await app.request('/api/auth/organization/search?offset=1', { cookie: ana })).json()
    expect(second).toEqual({ organizations: every.organizations.slice(1), total: every.total })
    expect((await app.request('/api/auth/organization/switch', { cookie: ana, body: { organizationId: '2' } })).status).toBe(200)
    expect(app.audited).toEqual([{ type: 'organization.entered', at: expect.any(String), actor: { id: expect.any(String), roles: ['support'] }, organization: '2', origin: expect.any(Object) }])
    const claims = await claimsOf(app, ana)
    expect(claims).toMatchObject({ role: 'support', org: '2' })
    expect(claims).not.toHaveProperty('org_role')
    // The next sign-in starts there
    expect(await claimsOf(app, await app.signIn('ana@example.com'))).toMatchObject({ org: '2' })
  })

  it('refuses someone without a global role an organization they are not in, and the search', async () => {
    const app = await serve({}, { people: true })
    const sanne = await app.signIn('sanne@example.com')
    expect(await (await app.request('/api/auth/organization/switch', { cookie: sanne, body: { organizationId: '2' } })).json()).toMatchObject({ code: 'NOT_A_MEMBER' })
    expect((await app.request('/api/auth/organization/search?query=Glo', { cookie: sanne })).status).toBe(403)
    expect((await app.request('/api/auth/organization/search', { cookie: sanne })).status).toBe(403)
    expect((await app.request('/api/auth/organization/set-active', { cookie: sanne, body: { organizationId: '1' } })).status).toBe(404)
    expect(app.audited).toEqual([])
  })

  // Another page on the same site sends the session cookie along: a switch it sends as `text/plain`, which needs no
  // preflight, or from its own origin is refused before it reads the session.
  it('refuses a switch sent as text/plain or from another origin, and leaves the organization as it was', async () => {
    const app = await serve({}, { people: true })
    // Better Auth skips its origin check under a test runner, so it is turned back on here.
    ;(await app.auth.$context).skipOriginCheck = false
    const ana = await app.signIn('ana@example.com')
    const switchTo = (headers: Record<string, string>) => app.request('/api/auth/organization/switch', { cookie: ana, body: { organizationId: '2' }, headers })
    expect((await switchTo({ 'content-type': 'text/plain' })).status).toBe(415)
    expect(await (await switchTo({ origin: 'http://shop.localhost:5173' })).json()).toMatchObject({ code: 'INVALID_ORIGIN' })
    expect(app.audited).toEqual([])
    expect(await claimsOf(app, ana)).not.toHaveProperty('org')
    expect((await switchTo({})).status).toBe(200)
  })
})

describe('deleting an organization', () => {
  it('is refused while it has records, and done once it has none', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const refused = await app.request('/api/auth/organization/delete', { cookie: bo, body: { organizationId: '1' } })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'ORGANIZATION_HAS_RECORDS', message: expect.stringContaining('companies') })
    await createOrganization(app.auth, { name: 'Empty', slug: 'empty', owner: 'bo@example.com' })
    expect((await app.request('/api/auth/organization/delete', { cookie: bo, body: { organizationId: '3' } })).status).toBe(200)
    expect((await listOrganizations(app.auth, everyOrganization('the test reads every organization'))).organizations.map((organization) => organization.slug)).toEqual(['acme', 'globex', 'default'])
  })
})

describe("a person's own invitations", () => {
  it('are listed and shown for the address one is signed in as, and one of them accepted as that address only', async () => {
    const app = await serve({}, { people: true })
    const bo = await app.signIn('bo@example.com')
    const { id } = (await (await app.request('/api/auth/organization/invite-member', { cookie: bo, body: { email: 'ana@example.com', role: 'member', appRoles: ['sales'] } })).json()) as { id: string }
    const ana = await app.signIn('ana@example.com')
    const listed = await app.request('/api/auth/organization/list-user-invitations', { cookie: ana })
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual([expect.objectContaining({ id, email: 'ana@example.com', role: 'member', appRoles: ['sales'], organizationName: 'Acme', status: 'pending' })])
    const sanne = await app.signIn('sanne@example.com')
    expect(await (await app.request('/api/auth/organization/list-user-invitations', { cookie: sanne })).json()).toEqual([])
    expect(await (await app.request(`/api/auth/organization/get-invitation?id=${id}`, { cookie: ana })).json()).toMatchObject({ id, organizationName: 'Acme', inviterEmail: 'bo@example.com' })

    expect(await (await app.request('/api/auth/invitation/accept-own', { cookie: sanne, body: { invitationId: id } })).json()).toMatchObject({ code: 'NOT_THE_INVITED_ADDRESS' })
    expect((await app.request('/api/auth/invitation/accept-own', { cookie: ana, body: { invitationId: id } })).status).toBe(200)
    expect(await claimsOf(app, ana)).toMatchObject({ role: 'support', org: '1', org_role: 'member' })
    expect(await (await app.request('/api/auth/organization/list-user-invitations', { cookie: ana })).json()).toEqual([])
    expect(await (await app.request('/api/auth/invitation/accept-own', { cookie: ana, body: { invitationId: id } })).json()).toMatchObject({ code: 'INVITATION_INVALID' })
  })
})

describe('creating an organization by its name', () => {
  it('derives the slug from the name, adds a suffix when another has it, and names the app\'s word in the status', async () => {
    const names = { singular: 'Workspace', plural: 'Workspaces' }
    const ids = ['3', '4']
    const app = await serve({ organizations: { default: { id: 'default', name: 'Default', slug: 'default' }, generateId: () => ids.shift()!, create: 'everyone', names, createDescription: 'Where your team talks.' } }, { people: true })
    const bo = await app.signIn('bo@example.com')
    const fresh = await app.request('/api/auth/organization/create', { cookie: bo, body: { name: ' Initech  ' } })
    expect(await fresh.json()).toMatchObject({ id: '3', name: 'Initech', slug: 'initech' })
    const clash = await (await app.request('/api/auth/organization/create', { cookie: bo, body: { name: 'Acme' } })).json()
    expect(clash).toMatchObject({ id: '4', name: 'Acme', slug: expect.stringMatching(/^acme-[a-z0-9]{6}$/) })
    expect((await app.request('/api/auth/organization/create', { cookie: bo, body: { name: '  ' } })).status).toBe(400)
    expect((await (await app.request('/api/auth/status')).json()).organizations).toMatchObject({ create: 'everyone', names, createDescription: 'Where your team talks.' })
  })
})
