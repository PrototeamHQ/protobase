import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { structureProblems } from './check-structure'
import { defaultListPage } from './default-list-page'
import { ListFilters } from './list-page-blocks'

describe('defaultListPage', () => {
  it('draws the header, the chart, the filters and the display under the list page root', () => {
    const page = defaultListPage()
    expect(page.type).toBe('ListPage')
    expect(page.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['ListHeader', 'ListChart', 'ListFilters', 'ListDisplay'])
  })

  it("refuses a list page's blocks in a page's tree", () => {
    expect(structureProblems(Page({ title: 'Home', children: ListFilters({}) }))).toEqual(["<Page> › <ListFilters>: <ListFilters> draws only in a list page's tree"])
  })
})
