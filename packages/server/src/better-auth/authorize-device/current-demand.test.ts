import { describe, expect, it } from 'vitest'
import { defaultSignInPolicy, type SignInPolicy } from '../sign-in-policy'
import { fakeContext } from '../testing/fake-adapter'
import { currentDemand } from './current-demand'
import type { DeviceGrant } from './device-records'

const person = { id: 'u1', role: 'editor,reader', twoFactorEnabled: true }
const byCode: DeviceGrant = { role: 'editor', proof: 'second-step', factor: 'app-1' }
const byPasskey: DeviceGrant = { role: 'editor', proof: 'passkey', factor: 'key-1' }
const byRole: DeviceGrant = { role: 'editor', proof: 'session' }

type Now = { policy?: Partial<SignInPolicy>; user?: Partial<typeof person>; tables?: Parameters<typeof fakeContext>[0]; organizationId?: string; organizations?: boolean }

const demandNow = async ({ policy, user, tables, organizationId, organizations = false }: Now) => {
  const { context } = fakeContext({ twoFactor: [{ id: 'app-1', userId: 'u1' }], passkey: [{ id: 'key-1', userId: 'u1' }], ...tables })
  const app = { mail: true, signInPolicy: { ...defaultSignInPolicy, ...policy }, organizations, pinned: async () => undefined }
  return currentDemand(context, app, { ...person, ...user }, organizationId)
}
const stands = async (grant: DeviceGrant, now: Now = {}) => (await demandNow(now)).grantStands(grant)
const ends = async (grant: DeviceGrant, now: Now = {}) => (await demandNow(now)).grantEnds(grant)

describe('whether an authorization still answers what the app asks', () => {
  it('stands while the app asks no more than was proven', async () => {
    expect(await stands(byCode)).toBe(true)
    expect(await stands(byPasskey)).toBe(true)
    expect(await stands(byRole, { user: { twoFactorEnabled: false } })).toBe(true)
  })

  it('counts a code no longer once the app requires a passkey', async () => {
    expect(await stands(byCode, { policy: { passkey: 'required' } })).toBe(false)
    expect(await stands(byPasskey, { policy: { passkey: 'required' } })).toBe(true)
  })

  it('counts a passkey no longer once the app forbids them, also while it asks nothing', async () => {
    const policy = { passkey: 'forbidden' } as const
    const nothingAsked = { twoFactorEnabled: false, role: 'editor' }
    expect(await stands(byPasskey, { policy })).toBe(false)
    expect(await stands(byPasskey, { policy, user: { twoFactorEnabled: false } })).toBe(false)
    expect(await ends(byPasskey, { policy, user: nothingAsked })).toBe(true)
    expect(await ends(byPasskey, { user: nothingAsked })).toBe(false)
    expect(await stands(byCode, { policy })).toBe(true)
  })

  it('counts a choice of role no longer once the person turns a second step on', async () => {
    expect(await stands(byRole)).toBe(false)
  })

  it('ends with the authenticator app it was proven with, also when another takes its place', async () => {
    expect(await stands(byCode, { tables: { twoFactor: [{ id: 'app-2', userId: 'u1' }] } })).toBe(false)
    expect(await stands(byCode, { tables: { twoFactor: [] } })).toBe(false)
  })

  it('ends with the passkey it was proven with, whatever other passkeys they have', async () => {
    expect(await stands(byPasskey, { tables: { passkey: [{ id: 'key-2', userId: 'u1' }] } })).toBe(false)
    expect(await stands(byPasskey, { tables: { passkey: [{ id: 'key-1', userId: 'someone-else' }] } })).toBe(false)
  })

  it('ends with its role, and holds in its own organization alone', async () => {
    expect(await stands(byCode, { user: { role: 'reader' } })).toBe(false)
    const inFirst = { ...byCode, organizationId: 'first' }
    const members = { member: [{ id: 'm1', organizationId: 'first', userId: 'u1', role: 'member', appRoles: '["editor"]' }, { id: 'm2', organizationId: 'second', userId: 'u1', role: 'member', appRoles: '["editor"]' }] }
    const user = { role: 'user' }
    expect(await stands(inFirst, { user, tables: members, organizations: true, organizationId: 'first' })).toBe(true)
    expect(await stands(inFirst, { user, tables: members, organizations: true, organizationId: 'second' })).toBe(false)
  })

  it('ends with the membership it was given in, also when they are added again', async () => {
    const inFirst = { ...byCode, organizationId: 'first', membership: 'm1' }
    const as = (id: string, user = {}): Now => ({ user: { role: 'user', ...user }, tables: { member: [{ id, organizationId: 'first', userId: 'u1', role: 'member', appRoles: '["editor"]' }] }, organizations: true, organizationId: 'first' })
    expect([await stands(inFirst, as('m1')), await ends(inFirst, as('m1'))]).toEqual([true, false])
    expect([await stands(inFirst, as('m2')), await ends(inFirst, as('m2'))]).toEqual([false, true])
    // Also while the app asks nothing.
    expect(await ends(inFirst, as('m2', { twoFactorEnabled: false }))).toBe(true)
  })
})
