import { describe, expect, it } from 'vitest'
import { f } from '../fields'
import { resource } from '../resource'
import { defineRoles } from './roles'
import { resolveAccess } from './resolve'

const workspaces = resource('workspaces').actionCapabilities({ deploy: 'Deploy' })
  .table('workspaces').fields({ id: f.integer(), owner_id: f.integer() }).primaryKey((r) => r.id).owner((r) => r.owner_id).explicitGrants()
const deploy = workspaces.actionCapability('deploy')

describe('action capabilities', () => {
  it('keeps the typed action and its label through the resource builder chain', () => {
    expect(deploy).toBe('workspaces.deploy')
    expect(workspaces.toModel().actionCapabilities).toEqual({ deploy: 'Deploy' })
    const unknownActions = () => {
      // @ts-expect-error a name absent from this resource
      workspaces.actionCapability('preview')
      // @ts-expect-error a raw custom capability did not come from a declaration
      defineRoles({ operator: ['workspaces.preview'] })
      // @ts-expect-error the declared action belongs to a different resource
      defineRoles<'apps'>({ operator: [deploy] })
    }
    expect(unknownActions).toBeTypeOf('function')
    expect(() => workspaces.actionCapability('preview' as never)).toThrow('has no action capability "preview"')
  })

  it('rejects action scopes, limits, anonymous grants and declarations that lack a name or label', () => {
    expect(() => workspaces.actionCapabilities({ read: 'Read' })).toThrow('cannot declare "read"')
    expect(() => workspaces.actionCapabilities({ 'invalid.name': 'Invalid' })).toThrow('cannot declare "invalid.name"')
    expect(() => workspaces.actionCapabilities({ deploy: ' ' })).toThrow('must give action "deploy" a label')
    expect(() => defineRoles({ member: ['workspaces.deploy.own' as never] })).toThrow('Invalid capability')
    expect(() => defineRoles({ member: [{ 'workspaces.deploy': { filter: 'id = 1' } } as never] })).toThrow('do not take field lists or row filters')
    expect(() => defineRoles({ anonymous: [deploy] })).toThrow('may only read, or create')
  })

  it('uses the same unrestricted grant for action rules and function gates', async () => {
    const roles = defineRoles({
      owner: ['workspaces.*.own'],
      limited: [{ 'workspaces.*': { filter: 'id = 1' } }],
      updater: ['workspaces.update'],
      global: ['*.*'],
      operator: [deploy],
      named: ['workspaces.*'],
      admin: ['*'],
    })
    const secured = workspaces.access({ update: roles.can(deploy) })
    for (const [role, allowed] of Object.entries({ owner: false, limited: false, updater: false, global: false, operator: true, named: true, admin: true })) {
      const user = { id: 1, roles: [role] }
      expect(roles.holds(user, deploy, secured.toModel()), role).toBe(allowed)
      expect((await resolveAccess(secured, { user }, { roles })).operations.update, role).toBe(allowed)
    }
    expect(roles.has({ roles: ['owner'] }, deploy)).toBe(false)
    expect(roles.has({ roles: ['limited'] }, deploy)).toBe(false)
  })
})
