import { describe, expect, it } from 'vitest'
import { Action, Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { RecordRepeater, RelatedList } from './list-blocks'
import type { LayoutNode } from './node'
import { models } from './testing/models'

const actions: Record<string, string[]> = { subscriptions: ['cancel'], paymentMethods: ['makeDefault', 'remove'] }
const inputs: Record<string, string[]> = { 'paymentMethods.remove': ['why'] }
const input = { models, actions: (resource: string) => new Set(actions[resource] ?? []), actionInputs: (resource: string, name: string) => new Set(inputs[`${resource}.${name}`] ?? []) }
const page = (...children: LayoutNode[]) => ({ name: 'test', title: 'Test', tree: Page({ title: 'x', children: RecordCard({ resource: 'subscriptions', recordKey: '1', children: RelatedList({ reference: 'paymentMethods', target: 'id', children }) }) }) })
const at = '<Page> › <RecordCard resource="subscriptions"> › <RelatedList reference="paymentMethods">'

describe("an Action block's own options", () => {
  it('takes disable conditions over the records it runs on, all in a list and wording of its inputs', () => {
    const block = Action({ name: 'remove', all: true, disable: [{ when: 'isDefault', reason: '{{brand}} is the default card.', offer: 'makeDefault' }], intro: false, inputs: { why: { label: 'Why', empty: 'Nothing to say.' } } })
    expect(pageProblems(page(block), input)).toEqual([])
  })

  it('names a disable condition its record does not have, all outside a list and wording of an input the action lacks', () => {
    const tree = page(RecordRepeater({ children: Action({ name: 'remove', all: true, disable: [{ when: 'nope', reason: 'x', offer: 'archive' }], inputs: { reason: { label: 'Reason' } } }) }))
    const where = `${at} › <RecordRepeater> › <Action name="remove">`
    expect(pageProblems(tree, input)).toEqual([
      `${where}: "all" is for an action that runs on every record of the list around it: put it in a RelatedList or LinkedRecords, outside its RecordRepeater`,
      `${where}: disable[0]: unknown field "nope" on paymentMethods`,
      `${where}: disable[0]: offers no action "archive" on paymentMethods; declare it with view('paymentMethods').actions(...)`,
      `${where}: inputs: action "remove" on paymentMethods has no input "reason"`,
    ])
  })

  it('refuses props of the wrong shape', () => {
    const tree = page(Action({ name: 'remove', disable: [{ when: 'isDefault' }] as never, intro: true as never })).tree
    expect(pageProblems({ name: 'test', title: 'Test', tree }, input)).toEqual([])
    expect(structureProblems(tree)).toEqual([
      expect.stringMatching(/"disable" must be a list of conditions/),
      expect.stringMatching(/"intro" must be text, or false for none/),
    ])
  })
})
