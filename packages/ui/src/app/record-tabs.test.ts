import { describe, expect, it } from 'vitest'
import type { LayoutItemModel, TabModel } from '@protobase/schema'
import { attentionTab, goneTab, shownTab, splitTabs, tabAt } from './record-tabs'

const section = (title: string, fields: string[]): LayoutItemModel => ({ kind: 'section', title, fields })
const tab = (title: string, items: TabModel['items']): TabModel => ({ kind: 'tab', title, items })
const one = tab('One', [{ kind: 'section', title: 'A', fields: ['a'] }])
const two = tab('Two', [{ kind: 'group', title: 'G', items: [{ kind: 'section', title: 'B', fields: ['b'] }] }])

describe('splitTabs', () => {
  it('has no tabs for a layout without them', () => {
    const layout = [section('A', ['a'])]
    expect(splitTabs(layout)).toEqual({ before: layout, tabs: [], after: [] })
  })

  it('puts the items before and after the run of tabs apart', () => {
    const before = section('Before', [])
    const after = section('After', [])
    expect(splitTabs([before, one, two, after])).toEqual({ before: [before], tabs: [one, two], after: [after] })
  })
})

describe('shownTab', () => {
  it('is the named tab, else the first', () => {
    expect(shownTab([one, two], { tab: 'Two' })).toBe(two)
    expect(shownTab([one, two], { tab: 'Gone' })).toBe(one)
    expect(shownTab([one, two], {})).toBe(one)
    expect(shownTab([], { tab: 'Two' })).toBeUndefined()
  })

  it('is the tab whose parameter the address holds, at its value or its title', () => {
    const development = { ...tab('Development', []), param: 'branch', value: 'development' }
    const staging = { ...tab('staging', []), param: 'branch' }
    expect(shownTab([one, development, staging], { params: { branch: 'development' } })).toBe(development)
    expect(shownTab([one, development, staging], { params: { branch: 'staging' } })).toBe(staging)
    expect(shownTab([one, development, staging], { tab: 'Development' })).toBe(one)
  })
})

describe('tabAt', () => {
  const development = { ...tab('Development', []), param: 'branch', value: 'development' }

  it("opens the first tab at no tab word, another by its title or its parameter, keeping the page's other parameters", () => {
    const at = { tab: 'Two', params: { branch: 'development', upgrade: 'done' } }
    expect(tabAt([one, two, development], one, at)).toEqual({ params: { upgrade: 'done' } })
    expect(tabAt([one, two, development], two, at)).toEqual({ tab: 'Two', params: { upgrade: 'done' } })
    expect(tabAt([one, two, development], development, {})).toEqual({ params: { branch: 'development' } })
  })
})

describe('attentionTab', () => {
  it('stays when the shown tab has the field, moves to the one that has it, and counts fields inside groups', () => {
    expect(attentionTab([one, two], one, (name) => name === 'a')).toBeUndefined()
    expect(attentionTab([one, two], one, (name) => name === 'b')).toBe(two)
    expect(attentionTab([one, two], two, (name) => name === 'a' || name === 'b')).toBeUndefined()
    expect(attentionTab([one, two], one, () => false)).toBeUndefined()
  })
})

describe('goneTab', () => {
  const dev: TabModel = { kind: 'tab', title: 'Development', param: 'branch', value: 'development', gone: '{{value}} is gone.', items: [] }
  const staging: TabModel = { kind: 'tab', title: 'Staging', param: 'branch', value: 'staging', items: [] }
  it('says a value of the parameter that no tab has is gone, and nothing for one a tab has', () => {
    const tabs = [one, dev, staging]
    expect(goneTab(tabs, tabs, { params: { branch: 'feature-x' } })).toBe('feature-x is gone.')
    expect(goneTab(tabs, tabs, { params: { branch: 'staging' } })).toBeUndefined()
    expect(goneTab(tabs, tabs, {})).toBeUndefined()
    // One the record no longer shows, as its condition fails, is gone too
    expect(goneTab(tabs, [one, dev], { params: { branch: 'staging' } })).toBe('staging is gone.')
  })
})
