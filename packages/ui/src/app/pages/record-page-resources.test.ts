import { describe, expect, it } from 'vitest'
import type { LayoutItemModel } from '@protobase/schema'
import { recordPageResources } from './record-page-resources'

const blocks = (...resources: string[]): LayoutItemModel => ({
  kind: 'blocks',
  tree: { type: 'Box', props: {}, children: [] },
  reads: { reads: resources.map((resource, index) => ({ block: `/children/${index}`, kind: 'list', resource, etag: false })), outside: [] },
})

describe('recordPageResources', () => {
  it('names what the block trees read and the related tables list, in tabs and groups too, each once', () => {
    const layout: LayoutItemModel[] = [
      { kind: 'section', title: 'Details', fields: ['title'] },
      blocks('approval_actions', 'approval_actions'),
      { kind: 'tab', label: 'Team', items: [{ kind: 'related', title: 'Members', resource: 'people', field: 'id', through: { resource: 'memberships', field: 'team_id' } }] },
      { kind: 'group', title: 'More', items: [blocks('comments')] },
    ] as LayoutItemModel[]
    expect(recordPageResources(layout)).toEqual(['approval_actions', 'people', 'memberships', 'comments'])
  })

  it('names nothing for a page without lists, or a block tree without a plan', () => {
    expect(recordPageResources([{ kind: 'section', title: 'Details', fields: ['title'] } as LayoutItemModel, { kind: 'blocks', tree: { type: 'Box', props: {}, children: [] } }])).toEqual([])
  })
})
