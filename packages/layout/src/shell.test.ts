import { describe, expect, it } from 'vitest'
import { Action, Page } from './blocks'
import { Menu } from './menu'
import { SelectInput } from './page-params'
import { Text } from './elements'
import { isShellSource, shell, type ShellActions } from './shell'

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
      topBarEnd: [],
      banner: [],
      actions: [{ name: 'help', label: 'Help', bulk: false, run: { kind: 'link', href: 'https://help.example.com' } }],
      data: {},
      signIn: { prefill: { email: 'demo@example.com' }, redeem: [{ param: 'access', function: 'redeem' }], notices: [{ text: 'A demo' }] },
    })
  })

  it('holds its function reads, by name', () => {
    expect(shell({ data: { billing: { function: 'app-billing', query: { full: true } } } }).toShellModel().data).toEqual({ billing: { function: 'app-billing', query: { full: true } } })
  })

  it('refuses a read whose name @data cannot take, or whose query has a slot', () => {
    expect(() => shell({ data: { Billing: { function: 'app-billing' } } })).toThrow('data: "Billing" is no read\'s name')
    expect(() => shell({ data: { billing: { function: 'app-billing', query: { app: '{{id}}' } } } })).toThrow('data "billing": query "app" takes only {{@params.<name>}}, a query parameter of the page\'s address, as no record is around the shell')
  })

  it("fills a read's query from the page's address, and reads it again until a condition holds", () => {
    const poll = { when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', every: 2, times: 15 }
    const data = { billing: { function: 'app-billing', query: { upgrade: '{{@params.upgrade}}', app: 'app-{{@params.app}}' }, poll } }
    expect(shell({ data }).toShellModel().data).toEqual(data)
  })

  it('refuses a poll whose conditions read what it cannot, or whose numbers are out of range', () => {
    const read = (poll: Record<string, unknown>) => () => shell({ data: { billing: { function: 'app-billing', poll: { when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', every: 2, times: 15, ...poll } as never } } })
    expect(read({ when: 'status = 1' })).toThrow('data "billing": poll "when" names status, but it reads @params.<name>, the page address only')
    expect(read({ until: '@data.plans.any = true' })).toThrow('data "billing": poll "until" names @data.plans.any, but it reads @data.billing.<key>, its own answer, and @params.<name> only')
    expect(read({ until: 'nope =' })).toThrow('data "billing": poll "until" is not a valid condition')
    expect(read({ every: 0.5, times: 500 })).toThrow(['data "billing": poll "every" is how many seconds between reads, a whole number from 1 to 3600', '  - data "billing": poll "times" is how many reads at most, a whole number from 1 to 100'].join('\n'))
  })

  it('refuses a tree that is a page, or sets the address around every page', () => {
    expect(() => shell({ banner: Page({ title: 'No', children: Text({ children: 'x' }) }) })).toThrow('banner: <Page>: <Page> is a composed page of its own')
    expect(() => shell({ topBar: SelectInput({ source: 'team', label: 'Team', choices: [{ id: 'a', name: 'A' }] }) })).toThrow('sets the page\'s address, and a shell tree is around every page')
  })

  it("places its own actions by name in its trees, such as in a menu, and refuses another's", () => {
    const actions = (a: ShellActions) => [a.link('docs', { label: 'Docs', href: 'https://example.com/docs' })]
    expect(() => shell({ topBar: Menu({ label: 'Help', children: Action({ name: 'docs', logo: '/logos/docs.svg' }) }), actions })).not.toThrow()
    expect(() => shell({ topBar: Menu({ label: 'Help', children: Action({ name: 'other' }) }), actions })).toThrow('topBar: <Menu> › <Action name="other">: needs a record')
    expect(() => shell({ topBar: Menu({ label: 'Help', children: Action({ name: 'docs', logo: 'logo.svg' }) }), actions })).toThrow('"logo" must be an https: URL or a path on the app\'s own origin, such as /logo.svg')
  })

  it("takes a sign-in notice that reads the sign-in page's public reads, and nothing else", () => {
    const signIn = (when: string, data = { demo: { function: 'demo-status' } }) => () => shell({ signIn: { notice: { text: 'A demo', when }, data } })
    expect(signIn('@data.demo.open = true')).not.toThrow()
    expect(shell({ signIn: { notice: { text: 'A demo', when: '@data.demo.open = true' }, data: { demo: { function: 'demo-status' } } } }).toShellModel().signIn).toEqual({ notices: [{ text: 'A demo', when: '@data.demo.open = true' }], data: { demo: { function: 'demo-status' } } })
    expect(signIn('@user.id = 1')).toThrow('signIn.notice: "when" names @user.id, but it reads only signIn.data\'s reads, as @data.<name>.<key>')
    expect(signIn('@data.other.open = true')).toThrow('signIn.notice: "when" names @data.other.open')
    expect(signIn('@data.demo.open = true', { demo: { function: 'demo-status', query: { app: '{{@params.app}}' } } } as never)).toThrow('signIn.data "demo": query "app" takes no {{…}}, as nobody has signed in')
  })
})
