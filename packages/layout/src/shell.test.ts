import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { SelectInput } from './page-params'
import { Text } from './elements'
import { isShellSource, shell } from './shell'

describe('shell', () => {
  it('holds its trees, actions and sign-in options as data', () => {
    const declared = shell({
      topBar: Text({ children: 'Hi' }),
      actions: (a) => [a.link('help', { label: 'Help', href: 'https://help.example.com' })],
      signIn: { prefill: { email: 'demo@example.com' }, redeem: { param: 'access', function: 'redeem' }, notice: { text: 'A demo' } },
    })
    expect(isShellSource(declared)).toBe(true)
    expect(declared.toShellModel()).toEqual({
      topBar: [{ type: 'Text', props: {}, children: ['Hi'] }],
      banner: [],
      actions: [{ name: 'help', label: 'Help', bulk: false, run: { kind: 'link', href: 'https://help.example.com' } }],
      signIn: { prefill: { email: 'demo@example.com' }, redeem: [{ param: 'access', function: 'redeem' }], notices: [{ text: 'A demo' }] },
    })
  })

  it('refuses a tree that is a page, or sets the address around every page', () => {
    expect(() => shell({ banner: Page({ title: 'No', children: Text({ children: 'x' }) }) })).toThrow('banner: <Page>: <Page> is a composed page of its own')
    expect(() => shell({ topBar: SelectInput({ source: 'team', label: 'Team', choices: [{ id: 'a', name: 'A' }] }) })).toThrow('sets the page\'s address, and a shell tree is around every page')
  })
})
