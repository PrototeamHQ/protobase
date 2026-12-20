import { describe, expect, it } from 'vitest'
import { Text, shell } from '@protobase/layout'
import { joinShells, shellTrees } from './join-shells'

const link = (name: string) => shell({ actions: (a) => [a.link(name, { label: name, href: 'https://example.com' })] }).toShellModel()

describe('joinShells', () => {
  it("joins the app's shell and each plugin's in order", () => {
    const app = shell({ topBar: Text({ children: 'App' }), signIn: { prefill: { email: 'demo@example.com' } } }).toShellModel()
    const plugin = shell({ banner: Text({ children: 'Plugin' }), actions: (a) => [a.link('help', { label: 'Help', href: 'https://help.example.com' })], signIn: { prefill: { password: 'demo' }, redeem: { param: 'access', function: 'redeem' }, notice: { text: 'A demo' } } }).toShellModel()
    const joined = joinShells([{ shell: app, label: 'The app' }, { shell: plugin, label: 'The plugin' }])
    expect(joined.topBar).toHaveLength(1)
    expect(joined.banner).toHaveLength(1)
    expect(joined.actions.map((action) => action.name)).toEqual(['help'])
    expect(joined.signIn).toEqual({ prefill: { email: 'demo@example.com', password: 'demo' }, redeem: [{ param: 'access', function: 'redeem' }], notices: [{ text: 'A demo' }] })
  })

  it('stops on an action, a field to fill in or a parameter to redeem that two of them hold', () => {
    expect(() => joinShells([{ shell: link('help'), label: 'The app' }, { shell: link('help'), label: 'The plugin' }])).toThrow('The plugin adds the shell action "help", which The app already has')
    const filling = shell({ signIn: { prefill: { email: 'a@example.com' } } }).toShellModel()
    expect(() => joinShells([{ shell: filling, label: 'The app' }, { shell: filling, label: 'The plugin' }])).toThrow('adds the sign-in field to fill in "email"')
    const redeeming = shell({ signIn: { redeem: { param: 'access', function: 'redeem' } } }).toShellModel()
    expect(() => joinShells([{ shell: redeeming, label: 'The app' }, { shell: redeeming, label: 'The plugin' }])).toThrow('adds the address parameter to redeem "access"')
    const reading = shell({ data: { billing: { function: 'app-billing' } } }).toShellModel()
    expect(() => joinShells([{ shell: reading, label: 'The app' }, { shell: reading, label: 'The plugin' }])).toThrow('adds the shell read "billing"')
  })

  it('is empty without any, and gives its trees as pages', () => {
    expect(joinShells([])).toEqual({ topBar: [], topBarEnd: [], banner: [], actions: [], data: {}, signIn: {} })
    expect(shellTrees(shell({ topBar: Text({ children: 'A' }), banner: Text({ children: 'B' }) }).toShellModel()).map((page) => page.name)).toEqual(['shell-0', 'shell-1'])
  })
})
