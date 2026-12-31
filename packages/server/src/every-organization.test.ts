import { describe, expect, it, vi } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { everyOrganizationSession } from './every-organization'
import { buildRegistry } from './registry'
import type { Session } from './types'

const registry = buildRegistry([
  resource('tickets').table('tickets').fields({ id: f.integer(), organization_id: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id),
  resource('products').table('products').fields({ id: f.integer() }).primaryKey((r) => r.id),
])
const tickets = registry.find('tickets')!
const roles = defineRoles({ admin: ['*'], support: ['tickets.read.all_organizations', 'products.read'] })
const deps = { accessOptions: { roles } } as unknown as Deps
const session = (acts: string[], global?: string[]): Session => ({
  user: { id: 'sam', roles: acts },
  tenant: 'acme',
  organization: { id: 'acme', role: 'admin' },
  memberships: async () => [],
  ...(global && { globalRoles: async () => global }),
})

describe('everyOrganizationSession', () => {
  it('works in no organization and holds the global roles alone', async () => {
    expect(await everyOrganizationSession(deps, tickets, session(['support', 'admin'], ['support']))).toEqual({ user: { id: 'sam', roles: ['support'] }, everyOrganization: true })
  })

  it('is none for a role held as a member, one that does not name the grant, or an authenticator that does not tell', async () => {
    expect(await everyOrganizationSession(deps, tickets, session(['support'], []))).toBeUndefined()
    expect(await everyOrganizationSession(deps, tickets, session(['admin'], ['admin']))).toBeUndefined()
    expect(await everyOrganizationSession(deps, tickets, session(['support']))).toBeUndefined()
  })

  it('reads the global roles only for a holder of the grant on that resource', async () => {
    const globalRoles = vi.fn(async () => ['admin', 'support'])
    await everyOrganizationSession(deps, tickets, { ...session(['admin']), globalRoles })
    await everyOrganizationSession(deps, registry.find('products')!, { ...session(['support']), globalRoles })
    expect(globalRoles).not.toHaveBeenCalled()
  })
})
