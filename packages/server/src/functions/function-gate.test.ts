import { describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { buildRegistry } from '../registry'
import type { Session } from '../types'
import { functionGate, requireCaller, shownGate } from './function-gate'

const roles = defineRoles<'vms' | 'console'>({
  admin: ['*'],
  operator: ['vms.*', 'console.read'],
  read_only: ['*.read'],
  owner: ['vms.update.own'],
})
const session = (...roles: string[]): Session => ({ user: { id: 1, roles } })
const callers = ['admin', 'operator', 'read_only', 'owner'] as const
const allowed = (gate: ReturnType<typeof functionGate>) => callers.filter((role) => gate(session(role)))

describe('functionGate', () => {
  it('lets only callers holding * call a function without roles or a capability, once the app defines roles', () => {
    expect(allowed(functionGate('start', {}, { roles }))).toEqual(['admin'])
    expect(allowed(functionGate('start', {}, { roles, defaultAccess: 'deny' }))).toEqual(['admin'])
  })

  it('lets every signed-in caller in without the app’s roles, or with defaultAccess allow', () => {
    expect(allowed(functionGate('start', {}, {}))).toEqual(callers)
    expect(allowed(functionGate('start', {}, { roles, defaultAccess: 'allow' }))).toEqual(callers)
  })

  it('lets in callers whose roles hold all of the capability, in every row', () => {
    expect(allowed(functionGate('start', { capability: 'vms.update' }, { roles }))).toEqual(['admin', 'operator'])
    expect(allowed(functionGate('console', { capability: 'console.*' }, { roles }))).toEqual(['admin'])
    expect(allowed(functionGate('report', { capability: '*.read' }, { roles }))).toEqual(['admin', 'read_only'])
  })

  it('uses the declaration for an app action and respects named grants', () => {
    const vms = resource('vms').table('vms').fields({ id: f.integer() }).primaryKey((r) => r.id)
      .explicitGrants().actionCapabilities({ start: 'Start' })
    const start = vms.actionCapability('start')
    const actionRoles = defineRoles({ admin: ['*'], operator: ['vms.*'], read_only: ['*.*'], owner: [start] })
    const gate = functionGate('start', { capability: start }, { roles: actionRoles, findResource: buildRegistry([vms]).find })
    expect(allowed(gate)).toEqual(['admin', 'operator', 'owner'])
    const unknownAction = () => {
      // @ts-expect-error a raw custom capability did not come from a declaration
      functionGate('start', { capability: 'vms.strt' }, { roles: actionRoles })
    }
    expect(unknownAction).toBeTypeOf('function')
  })

  it('lets in callers with one of the roles, and anyone for a public function', () => {
    expect(allowed(functionGate('start', { roles: ['operator', 'owner'] }, { roles }))).toEqual(['operator', 'owner'])
    expect(allowed(functionGate('hook', { public: true }, { roles }))).toEqual(callers)
  })

  it('refuses at startup a capability it cannot check', () => {
    expect(() => functionGate('start', { capability: 'vms.update' }, {})).toThrow('needs the capability "vms.update", but the app defines no roles')
    expect(() => functionGate('start', { roles: ['admin'], capability: 'vms.update' }, { roles })).toThrow('both roles and a capability')
    expect(() => functionGate('start', { capability: 'vms.read.all_organizations' }, { roles })).toThrow('only the resources API reads by')
    expect(() => functionGate('start', { capability: 'vms.start' as never }, { roles })).toThrow('Invalid capability "vms.start"')
    expect(() => functionGate('start', {}, { roles: { can: roles.can } })).toThrow('have no holds(user, capability)')
  })
})

describe('shownGate', () => {
  const visitor: Session = { user: { id: '', roles: ['anonymous'] }, anonymous: true }

  it('shows a visitor without a token only a public function, which its route admits without one', () => {
    expect(shownGate(functionGate('map', { roles: ['anonymous'] }, { roles }), { roles: ['anonymous'] })(visitor)).toBe(false)
    expect(shownGate(functionGate('map', { public: true }, { roles }), { public: true })(visitor)).toBe(true)
  })

  it('shows a signed-in caller what the gate admits', () => {
    expect(allowed(shownGate(functionGate('map', { roles: ['operator'] }, { roles }), { roles: ['operator'] }))).toEqual(['operator'])
  })
})

describe('requireCaller', () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000)
  const signedIn = (strong: Date | undefined, more: Partial<Session> = {}): Session => ({ user: { id: 1, roles: ['admin'] }, signIn: { staff: false, strongAt: async () => strong }, ...more })
  const gate = functionGate('rotate', {}, {})
  const code = (promise: Promise<void>) => promise.then(() => 'called', (problem: { slug?: string; extras?: { minutes?: number } }) => `${problem.slug}:${problem.extras?.minutes}`)

  it('lets in a strongSignIn function a caller whose sign-in proved a passkey or second step recently enough', async () => {
    expect(await code(requireCaller('rotate', gate, { strongSignIn: true }, signedIn(minutesAgo(5))))).toBe('called')
    expect(await code(requireCaller('rotate', gate, { strongSignIn: { minutes: 30 } }, signedIn(minutesAgo(20))))).toBe('called')
  })

  it('refuses it to one whose strong sign-in is older, missing, or no sign-in of their own, with the minutes it needs', async () => {
    expect(await code(requireCaller('rotate', gate, { strongSignIn: true }, signedIn(minutesAgo(20))))).toBe('strong-sign-in-required:15')
    expect(await code(requireCaller('rotate', gate, { strongSignIn: { minutes: 5 } }, signedIn(undefined)))).toBe('strong-sign-in-required:5')
    expect(await code(requireCaller('rotate', gate, { strongSignIn: true }, signedIn(minutesAgo(1), { client: { id: 'mcp', scopes: [] } })))).toBe('strong-sign-in-required:15')
  })

  it('asks nothing more of a function without it', async () => {
    expect(await code(requireCaller('rotate', gate, {}, signedIn(undefined)))).toBe('called')
  })
})
