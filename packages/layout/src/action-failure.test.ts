import { describe, expect, it } from 'vitest'
import { Action, Page } from './blocks'
import { RelatedList } from './list-blocks'
import { structureProblems } from './check-structure'

describe("an action's own failure in a list", () => {
  it('is refused, as its toast counts the records', () => {
    const tree = Page({ title: 'x', children: RelatedList({ reference: 'tasks', target: 'objective_id', children: Action({ name: 'archive', failure: 'below' }) }) })
    expect(structureProblems(tree, { stack: [], root: 'objectives' }).join('\n')).toMatch(/failure, report, ran, ask and keep are for one button/)
  })
})
