import { describe, expect, it } from 'vitest'
import { Action, CardTitle, Column } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { cardTreeReads } from './card-tree-fields'

const shops = resource('shops').table('shops').fields({ id: f.integer().readOnly(), name: f.text(), website: f.text(), open: f.boolean() }).primaryKey((r) => r.id)
const model = shops.toModel()
const shopsView = view<typeof shops>('shops')
  .actions((a) => [a.link('visit', { label: 'Visit', href: '{{website}}', when: 'open = true' })])
  .toModel(model)

describe('cardTreeReads', () => {
  it("reads the fields of a placed action's condition and of its link, without which its button does not show", () => {
    expect(cardTreeReads(Column({ children: [CardTitle({ source: 'name' }), Action({ name: 'visit' })] }), model, shopsView).sort()).toEqual(['name', 'open', 'website'])
  })
})
