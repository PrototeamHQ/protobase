import type { GrantResource } from '@protobase/client'
import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { actionLabel, grantRight, grantTree, titleOf } from './tree'

const projects = resource('projects').table('projects').fields({ id: f.integer() }).primaryKey((r) => r.id)
const stages = resource('stages').table('stages').fields({ id: f.integer(), project_id: f.relation('projects'), label: f.text() })
  .primaryKey((r) => r.id).actionCapabilities({ publish: 'Make public' })
  .recordGrants({ parent: (r) => r.project_id, actions: ['read', 'publish'] })
const files = resource('files').table('files').fields({ id: f.text(), stage_id: f.relation('stages') })
  .primaryKey((r) => r.id).recordGrants({ parent: (r) => r.stage_id, actions: ['delete'] })

const declarations: GrantResource[] = [
  { name: 'files', parent: 'stages', actions: ['delete'], labels: {} },
  { name: 'stages', parent: 'projects', actions: ['read', 'publish'], labels: { publish: 'Make public' } },
  { name: 'projects', actions: [], labels: {} },
]
const resources = { files: files.toModel(), stages: stages.toModel(), projects: projects.toModel() }
const views = { stages: view<typeof stages>('stages').names({ singular: 'Stage', plural: 'Release stages' }).title((r) => r.label).toModel() }

describe('grant tree', () => {
  it('builds one branch per declaration independent of order, including a grouping parent', () => {
    const tree = grantTree(declarations, { resources, views })
    expect(tree).toHaveLength(1)
    expect(tree[0]!.name).toBe('projects')
    const children = tree[0]!.children
    expect(children).toHaveLength(1)
    expect(children[0]!.plural).toBe('Release stages')
    expect(children[0]!.children.map(({ name }) => name)).toEqual(['files'])
    expect(actionLabel(children[0]!, 'publish')).toBe('Make public')
  })

  it('does not turn a missing parent into a root or show an editor without a declaration', () => {
    expect(grantTree(declarations.slice(0, 2), { resources, views })).toEqual([])
    expect(grantTree([], { resources, views })).toEqual([])
  })

  it('names a readable row by its declared title and never substitutes an unreadable key', () => {
    const branch = grantTree(declarations, { resources, views })[0]!.children[0]!
    const node = { key: 'secret', actions: [], allowed: [], below: 0, allBelow: [], fromAll: [] }
    expect(titleOf(branch, node)).toBe('Unavailable record')
    expect(titleOf(branch, { ...node, record: { label: 'Preview' } })).toBe('Preview')
    expect(titleOf(branch, { ...node, key: '*' })).toBe('All release stages, including new ones')
  })

  it('round trips a record path, including a composite key and an action wildcard', () => {
    const path = ['projects', 5, 'stages', '*', 'files', ['nl', '9007199254740993']]
    const files = grantTree(declarations, { resources, views })[0]!.children[0]!.children[0]!
    expect(grantRight(path.slice(0, -2), files.name, path.at(-1)!, '*')).toEqual([...path, 'action:*'])
    expect(grantRight(['projects', 5], 'stages', '*', 'publish')).toEqual(['projects', 5, 'stages', '*', 'action:publish'])
  })
})
