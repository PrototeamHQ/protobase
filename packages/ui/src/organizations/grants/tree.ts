import type { GrantKey, GrantNode, GrantResource } from '@protobase/client'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { recordTitleOf } from '../../app/titles/record-title-of'
import type { MetaData } from '../../data/meta-data'
import { recordTitleField } from '../../live/model-helpers'
import { text } from '../messages'

export type Branch = GrantResource & {
  model?: ResourceModel
  view?: ViewModel
  fields: string[]
  plural: string
  plurals: Map<string, string>
  children: Branch[]
}

// The hierarchy comes from the manager's read. Even a parent with no readable fields can group grants.
export const grantTree = (resources: GrantResource[], meta: Pick<MetaData, 'resources' | 'views'> | null) => {
  const plurals = new Map<string, string>()
  const branches = new Map<string, Branch>()
  const roots: Branch[] = []
  for (const resource of resources) {
    const { name } = resource
    const model = meta?.resources[name]
    const view = meta?.views[name]
    const fields = model ? view?.titleFrom?.fields ?? [recordTitleField(model, view)] : []
    const plural = view?.names?.plural ?? resource.plural ?? name
    plurals.set(name, plural)
    branches.set(name, { ...resource, model, view, fields, plural, plurals, children: [] })
  }
  for (const branch of branches.values()) {
    if (branch.parent) branches.get(branch.parent)?.children.push(branch)
    else roots.push(branch)
  }
  return roots
}

export const titleOf = ({ model, view, plural }: Branch, node: GrantNode) => {
  if (node.key === '*') return text('allRecords', { plural })
  if (!node.record || !model) return text('hiddenRecord')
  return recordTitleOf(model, view, node.record, encodeKey(node.key))
}

export const actionLabel = (branch: Branch, action: string) => {
  if (action === '*') return text('allActions')
  if (action === 'read' || action === 'update' || action === 'delete') return text(action)
  return branch.labels[action]!
}

export const belowLabel = (branch: Branch, node: GrantNode) => {
  const all = node.allBelow.map((resource) => text('allRecords', { plural: branch.plurals.get(resource)! }))
  const labels = branch.children.map((child) => child.plural).join(', ')
  const count = node.below || !all.length ? [text('below', { labels, count: node.below })] : []
  return [...count, ...all].join(' · ')
}

export const inheritedLabels = (branch: Branch, node: GrantNode) => {
  const sources = new Map<string, Set<string>>()
  for (const right of node.fromAll) {
    const resource = right[right.lastIndexOf('*') - 1] as string
    const actions = sources.get(resource) ?? new Set<string>()
    actions.add(actionLabel(branch, String(right.at(-1)).slice('action:'.length)))
    sources.set(resource, actions)
  }
  return [...sources].map(([resource, actions]) => text('fromAll', { actions: [...actions].join(', '), plural: branch.plurals.get(resource)! }))
}

export const grantRight = (parent: GrantKey[], resource: string, key: GrantKey, action: string) =>
  [...parent, resource, key, 'action:' + action]
