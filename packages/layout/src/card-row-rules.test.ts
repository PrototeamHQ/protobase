import { describe, expect, it } from 'vitest'
import { CardRow, Page } from './blocks'
import { pageFindings } from './check-page'
import { Text } from './elements'
import { field, model } from './testing/models'

const models = { steps: model('steps', [field('id', 'integer', { readOnly: true }), field('text', 'text'), field('kind', 'enum', { enumValues: ['step', 'waiting'] })]) }
const input = { models, actions: () => new Set<string>() }
const problems = (rules: boolean | string, layout: 'list' | 'row' = 'list') =>
  pageFindings({ name: 'p', title: 'P', tree: Page({ title: 'P', children: CardRow({ resource: 'steps', layout, rules, children: Text({ children: '{{text}}' }) }) }) }, input).problems

describe("a list's rules", () => {
  it('go everywhere, nowhere, or above each line a condition over its record holds for', () => {
    expect(problems(false)).toEqual([])
    expect(problems("kind != 'waiting'")).toEqual([])
  })

  it("refuse a condition over what a line's record does not have, and a row of cards, which has no rules", () => {
    expect(problems("knd != 'waiting'")[0]).toContain('rules: ')
    expect(problems(false, 'row')[0]).toContain('only a list parts its lines by rules')
  })
})
