import { describe, expect, it } from 'vitest'
import { FunctionData, Table, Text } from '@protobase/layout'
import type { BlockElementModel, LayoutItemModel } from '@protobase/schema'
import { mainReads } from './main-reads'

describe("a record page's main reads", () => {
  it("are the resources and functions its items read, through groups and tabs, each once", () => {
    const blocks = { kind: 'blocks', tree: Table({ resource: 'builds', children: FunctionData({ name: 'log', function: 'build-log', children: Text({ children: '{{line}}' }) }) }) as unknown as BlockElementModel } as LayoutItemModel
    const items = [
      { kind: 'section', title: 'App', fields: ['name'] },
      { kind: 'related', title: 'Deployments', resource: 'deployments', field: 'app_id' },
      { kind: 'tab', title: 'More', items: [{ kind: 'group', title: 'Members', items: [{ kind: 'related', title: 'Members', resource: 'members', field: 'user_id', through: { resource: 'memberships', field: 'app_id' } }] }, blocks] },
      { kind: 'related', title: 'Again', resource: 'deployments', field: 'app_id' },
    ] as LayoutItemModel[]
    expect(mainReads(items)).toEqual({ resources: ['deployments', 'members', 'memberships', 'builds'], functions: ['build-log'] })
  })
})
