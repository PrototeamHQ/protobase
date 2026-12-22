import { describe, expect, it } from 'vitest'
import { appPath, readAppPath } from './app-address'
import { layout as l } from './layout'

describe("a record page's tab address", () => {
  it('takes a condition, and a parameter of the address that opens it', () => {
    expect(l.tab('Development', [], { when: 'development_branch_id:*', param: 'branch', value: 'development' })).toEqual({ kind: 'tab', title: 'Development', items: [], when: 'development_branch_id:*', param: 'branch', value: 'development' })
  })

  it("refuses a parameter that is no name or one the record's address takes, and a value without one", () => {
    expect(() => l.tab('A', [], { param: 'Branch' })).toThrow('l.tab "A": "param" "Branch" is no parameter name')
    expect(() => l.tab('A', [], { param: 'edit' })).toThrow('l.tab "A": "param" "edit" is a word of the record\'s own address')
    expect(() => l.tab('A', [], { value: 'a' })).toThrow('l.tab "A": "value" goes with "param"')
  })

  it("is written in a record's address and read back, beside the record's own words", () => {
    const address = { kind: 'record' as const, resource: 'apps', key: '7', tab: 'Keys', params: { branch: 'development' } }
    expect(appPath(address)).toBe('/apps/7?tab=Keys&branch=development')
    expect(readAppPath('/apps/7?tab=Keys&branch=development&edit=true', new Set())).toEqual({ ...address, edit: true })
    expect(readAppPath('/apps/7', new Set())).toEqual({ kind: 'record', resource: 'apps', key: '7' })
  })
})
