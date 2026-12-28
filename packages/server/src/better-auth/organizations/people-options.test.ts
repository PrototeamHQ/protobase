import { f, resource, view } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { checkPeople, peopleFeature, peopleRoles } from './people-options'

describe('the app people config', () => {
  it('has no implicit audience and accepts only configured roles', () => {
    expect(peopleRoles(undefined, ['admin', 'staff', 'customer'])).toBeUndefined()
    expect(peopleRoles(['staff', 'staff'], ['admin', 'staff', 'customer'])).toEqual(['staff'])
    expect(() => peopleRoles([], ['admin'])).toThrow('auth.people needs at least one role')
    expect(() => peopleRoles(['missing'], ['admin'])).toThrow('auth.people names "missing"')
  })

  it('requires an audience for app-wide channels, members fields, status and calls', () => {
    const groups = resource('groups').table('groups').fields({ id: f.integer(), users: f.json() }).primaryKey((r) => r.id)
    const shown = view<typeof groups>('groups').fields((r) => ({ users: r.users.widget('members') })).toModel(groups.toModel())
    const shared = { groups: { members: { field: 'users', organization: 'when-null' } } }
    expect(() => checkPeople(peopleFeature([], shared, undefined, undefined), undefined)).toThrow('realtime.relay.channels.groups.members.organization needs auth.people')
    expect(() => checkPeople(peopleFeature([shown], undefined, undefined, undefined), undefined)).toThrow('The members field groups.users needs auth.people')
    expect(() => checkPeople(peopleFeature([], undefined, {}, undefined), undefined)).toThrow('status needs auth.people')
    expect(() => checkPeople(peopleFeature([], undefined, undefined, {}), undefined)).toThrow('calls needs auth.people')
  })

  it('accepts a pin only once the auth store confirms it', async () => {
    await expect(checkPeople('status', { available: async () => false })()).rejects.toThrow('status needs auth.people')
    await expect(checkPeople('status', { available: async () => true })()).resolves.toBeUndefined()
  })
})
