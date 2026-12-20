import { describe, expect, it } from 'vitest'
import { Action, Dialog, Input, Link, Menu, Show, Text, dialog, shell, type CallerAccess } from '@protobase/layout'
import { callerShell } from './caller-shell'

const model = shell({
  topBar: Show({ when: '@session.guest = true', children: Text({ children: 'Guest' }) }),
  actions: (a) => [
    a.flow('keep_app', { label: 'Keep this app', when: '@session.guest = true', steps: [{ call: 'keep-app', name: 'claim' }, { go: '{{@data.claim.url}}' }] }),
    a.link('help', { label: 'Help', href: 'https://help.example.com', when: '@user.roles:"member"' }),
  ],
}).toShellModel()

const access = (facts: Record<string, boolean>, roles: string[], functions: (name: string) => boolean = (name) => name === 'keep-app'): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), functions, reader: { roles, facts } })

describe('callerShell', () => {
  it('keeps what holds for the caller, without the conditions it decided', () => {
    const shown = callerShell(model, access({ guest: true }, ['member'])).shell
    expect(shown?.actions?.map((action) => action.name)).toEqual(['keep_app', 'help'])
    expect(shown?.actions?.[0]).not.toHaveProperty('when')
    expect(shown?.topBar?.[0]?.tree.children).toHaveLength(1)
  })

  it('leaves out an action whose condition fails, and a flow whose function the caller may not call', () => {
    expect(callerShell(model, access({ guest: false }, ['member'])).shell?.actions?.map((action) => action.name)).toEqual(['help'])
    expect(callerShell(model, access({ guest: true }, ['member'], () => false)).shell?.actions?.map((action) => action.name)).toEqual(['help'])
  })

  it('serves the tree it keeps last in the bar as its top bar, pruned for the caller', () => {
    const ending = shell({ topBarEnd: Show({ when: '@session.guest = true', children: Text({ children: 'Keep this app' }) }) }).toShellModel()
    expect(callerShell(ending, access({ guest: true }, ['member'])).shell?.topBarEnd?.[0]?.tree.children).toHaveLength(1)
    expect(callerShell(ending, access({ guest: false }, ['member'])).shell?.topBarEnd?.[0]?.tree.children ?? []).toHaveLength(0)
  })

  it('is nothing when nothing is left', () => {
    expect(callerShell(shell({ actions: (a) => [a.link('help', { label: 'Help', href: 'https://help.example.com', when: '@user.roles:"member"' })] }).toShellModel(), access({}, [])).shell).toBeUndefined()
  })

  it('keeps a when that reads the shell reads for the page to decide, and serves only the reads the caller may make', () => {
    const billing = shell({
      data: { billing: { function: 'app-billing' }, staff: { function: 'staff-only' } },
      actions: (a) => [a.flow('upgrade', { label: 'Upgrade', when: '@data.billing.payer = true', steps: [{ call: 'checkout', name: 'checkout' }, { go: '{{@data.checkout.url}}' }] })],
    }).toShellModel()
    const shown = callerShell(billing, access({}, ['member'], (name) => name !== 'staff-only')).shell
    expect(shown?.actions?.[0]?.when).toBe('@data.billing.payer = true')
    expect(shown?.data).toEqual({ billing: { function: 'app-billing' } })
  })

  it('serves the dialogs its flows open on no record, and leaves out a flow whose dialog the caller does not get', () => {
    const plans = dialog('plans', Dialog({ title: 'Plans', children: Input({ name: 'plan', label: 'Plan' }) })).toModel()
    const opens = shell({ actions: (a) => [a.flow('upgrade', { label: 'Upgrade', steps: [{ dialog: 'plans' }, { call: 'checkout', body: { plan: '{{@form.plan}}' } }] })] }).toShellModel()
    const served = callerShell(opens, access({}, ['member'], (name) => name === 'checkout'), [plans])
    expect(served.dialogs.map((entry) => [entry.name, entry.resource])).toEqual([['plans', undefined]])
    expect(served.shell?.actions?.map((action) => action.name)).toEqual(['upgrade'])
    expect(callerShell(opens, access({}, ['member'], (name) => name === 'checkout'), []).shell).toBeUndefined()
  })

  it("places the shell's own actions its menu names, and leaves out of it those the caller does not get", () => {
    const menu = shell({
      data: { workspace: { function: 'workspace' } },
      topBar: Menu({ label: 'Connect AI', children: [Link({ href: 'https://chat.example/new?workspace={{@data.workspace.slug}}', logo: '/logos/chat.svg', children: 'Chat' }), Action({ name: 'editor', logo: '/logos/editor.svg' }), Action({ name: 'staff_tool' })] }),
      actions: (a) => [
        a.flow('editor', { label: 'Editor', steps: [{ call: 'editor-steps' }] }),
        a.flow('staff_tool', { label: 'Staff tool', steps: [{ call: 'staff-only' }] }),
      ],
    }).toShellModel()
    const shown = callerShell(menu, access({}, ['member'], (name) => name !== 'staff-only')).shell
    expect(shown?.actions?.map((action) => action.name)).toEqual(['editor'])
    expect(shown?.topBar?.[0]?.tree.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['Link', 'Action'])
  })
})
