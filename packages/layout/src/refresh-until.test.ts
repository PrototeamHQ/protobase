import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { pageProblems } from './check-page'
import { Text } from './elements'
import { FunctionData } from './form-inputs'
import type { LayoutNode } from './node'
import { Refresh } from './refresh'
import { nested as models } from './testing/models'

const problems = (tree: LayoutNode) => pageProblems({ name: 'billing', title: 'Billing', tree }, { models, actions: () => new Set() })
const billing = (refresh: Parameters<typeof Refresh>[0]) => Page({ title: 'Billing', params: ['upgrade'], children: FunctionData({ name: 'billing', function: 'workspace-billing', children: Refresh(refresh) }) })

describe('a Refresh that stops', () => {
  it("starts on the address, stops once a function read's answer says so or its tries run out", () => {
    expect(problems(billing({ every: 2, when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', times: 15, ranOut: Text({ children: 'Reload in a minute.' }), children: Text({ children: 'Waiting' }) }))).toEqual([])
  })

  it('refuses a stop that is no condition, and a line for running out without tries', () => {
    expect(problems(billing({ every: 2, until: 'subscribed =', children: Text({ children: 'Waiting' }) }))[0]).toMatch(/<Refresh>: until: .*not a valid condition/)
    expect(problems(billing({ every: 2, ranOut: Text({ children: 'Reload' }), children: Text({ children: 'Waiting' }) }))).toContain('<Page> › <FunctionData name="billing"> › <Refresh>: "ranOut" shows once its "times" ran out; give it "times"')
  })
})
